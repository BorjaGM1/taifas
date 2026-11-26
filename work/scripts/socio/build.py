"""Build work/out/socio.json from INE (Padrón, ADRH, EPA, IDB) + Eurostat edat_lfse_04."""
import json, os, re, sys, unicodedata
sys.path.insert(0, os.path.dirname(__file__))
import dl

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.abspath(os.path.join(HERE, '..', '..'))
RAW = os.path.join(WORK, 'raw', 'socio')
OUT = os.path.join(WORK, 'out')
notes = []

PROV_CCAA = {  # INE province -> INE CCAA (official INE codification)
 '04':'01','11':'01','14':'01','18':'01','21':'01','23':'01','29':'01','41':'01',
 '22':'02','44':'02','50':'02','33':'03','07':'04','35':'05','38':'05','39':'06',
 '05':'07','09':'07','24':'07','34':'07','37':'07','40':'07','42':'07','47':'07','49':'07',
 '02':'08','13':'08','16':'08','19':'08','45':'08','08':'09','17':'09','25':'09','43':'09',
 '03':'10','12':'10','46':'10','06':'11','10':'11','15':'12','27':'12','32':'12','36':'12',
 '28':'13','30':'14','31':'15','01':'16','20':'16','48':'16','26':'17','51':'18','52':'19'}
NUTS2_CCAA = {'ES61':'01','ES24':'02','ES12':'03','ES53':'04','ES70':'05','ES13':'06','ES41':'07',
 'ES42':'08','ES51':'09','ES52':'10','ES43':'11','ES11':'12','ES30':'13','ES62':'14','ES22':'15',
 'ES21':'16','ES23':'17','ES63':'18','ES64':'19'}

def num(s):
    s = s.strip().strip('"')
    if s in ('', '..', '.', '-'):
        return None
    return float(s.replace('.', '').replace(',', '.'))

def rnd(v, d=1):
    return None if v is None else round(v, d)

def rows(t):
    p = os.path.join(RAW, f't{t}.csv')
    with open(p, encoding='utf-8-sig') as f:
        next(f)
        for line in f:
            yield line.rstrip('\n').split(';')

def norm(s):
    s = unicodedata.normalize('NFD', s.lower())
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return re.sub(r'[^a-z]', '', s)

muni, prov, ccaa = {}, {}, {}
def setm(code, k, v):
    if v is not None:
        muni.setdefault(code, {})[k] = v
def setp(code, k, v):
    if v is not None:
        prov.setdefault(code, {})[k] = v
def setc(code, k, v):
    if v is not None:
        ccaa.setdefault(code, {})[k] = v

# ---------- Padrón: cifras oficiales por municipio (table 29005) ----------
pop = {}
names = {}
for r in rows(29005):
    if r[1] != 'Total':
        continue
    code, name = r[0][:5], r[0][6:]
    names[code] = name
    v = num(r[3])
    if v is not None:
        pop.setdefault(code, {})[int(r[2])] = int(v)
POP_Y = max(y for d in pop.values() for y in d)
for c, d in pop.items():
    p1, p0 = d.get(POP_Y), d.get(2001)
    setm(c, 'pop', p1)
    setm(c, 'pop2001', p0)
    if p1 is not None and p0:
        setm(c, 'popChange', rnd((p1 - p0) / p0 * 100, 1))
    if d:
        setm(c, 'popPeakYear', max(d.items(), key=lambda kv: (kv[1], kv[0]))[0])

# ---------- ADRH (all-Spain municipal tables) ----------
def adrh(t, mapping):
    best = {}
    for r in rows(t):
        if len(r) < 6 or r[1] != '' or r[2] != '':
            continue  # keep municipality rows only (no distrito/sección)
        ind = r[3]
        if ind not in mapping:
            continue
        v = num(r[5])
        if v is None:
            continue
        code, y = r[0][:5], int(r[4])
        k = mapping[ind]
        cur = best.get((code, k))
        if cur is None or y > cur[0]:
            best[(code, k)] = (y, v)
    years = {}
    for (code, k), (y, v) in best.items():
        years.setdefault(k, {}).setdefault(y, 0)
        years[k][y] += 1
    return best, years

ADRH_Y = {}
inc, yrs = adrh(30824, {'Renta neta media por persona': 'incomePerson',
                        'Renta neta media por hogar': 'incomeHousehold',
                        'Mediana de la renta por unidad de consumo': 'incomeMedianUC'})
ADRH_Y.update({k: max(v) for k, v in yrs.items()})
for (c, k), (y, v) in inc.items():
    if y == ADRH_Y[k]:
        setm(c, k, int(round(v)))
gin, yrs = adrh(37677, {'Índice de Gini': 'gini', 'Distribución de la renta P80/P20': 'p80p20'})
ADRH_Y.update({k: max(v) for k, v in yrs.items()})
for (c, k), (y, v) in gin.items():
    if y == ADRH_Y[k]:
        setm(c, k, rnd(v, 1))
dem, yrs = adrh(30832, {'Porcentaje de población de 65 y más años': 'age65',
                        'Porcentaje de población española': '_esp',
                        'Edad media de la población': 'ageMean',
                        'Tamaño medio del hogar': 'hhSize',
                        'Porcentaje de hogares unipersonales': 'hhSingle',
                        'Porcentaje de población menor de 18 años': 'under18'})
ADRH_Y.update({k: max(v) for k, v in yrs.items()})
for (c, k), (y, v) in dem.items():
    if y != ADRH_Y[k]:
        continue
    if k == '_esp':
        setm(c, 'foreign', rnd(100 - v, 1))
    else:
        setm(c, k, rnd(v, 2 if k == 'hhSize' else 1))
ADRH_Y['foreign'] = ADRH_Y.pop('_esp')
print('ADRH years', ADRH_Y)

# ---------- IDB provincial tables ----------
provname = {}
def idb(t, key, filt=None, dec=2):
    best = {}
    for r in rows(t):
        if not re.match(r'^\d\d ', r[0]):
            continue
        if filt and not filt(r):
            continue
        v = num(r[-1])
        if v is None:
            continue
        pc = r[0][:2]
        provname[pc] = r[0][3:]
        y = int(r[-2])
        if pc not in best or y > best[pc][0]:
            best[pc] = (y, v)
    Y = max(y for y, v in best.values())
    for pc, (y, v) in best.items():
        if y == Y:
            setp(pc, key, rnd(v, dec))
    return Y
IDB_Y = {
  'lifeExp': idb(77117, 'lifeExp', lambda r: r[1] == 'Ambos sexos'),
  'birthRate': idb(67223, 'birthRate'),
  'ageMeanProv': idb(77157, 'ageMeanProv', lambda r: r[1] == 'Ambos sexos'),
  'motherAge': idb(77116, 'motherAge', lambda r: r[1] == 'Todos'),
}
print('IDB years', IDB_Y)

# ---------- EPA: tasa de paro por provincia (65349) ----------
q = {}
for r in rows(65349):
    if r[0] != 'Ambos sexos' or r[2] != 'Tasa de paro de la población' or not re.match(r'^\d\d ', r[1]):
        continue
    v = num(r[4])
    if v is not None:
        q.setdefault(r[1][:2], {})[r[3]] = v
allq = sorted({k for d in q.values() for k in d})
lastq = allq[-1]
full = [int(y) for y in {k[:4] for k in allq} if all(f'{y}T{i}' in allq for i in range(1, 5))]
EPA_Y = max(full)
for pc, d in q.items():
    qs = [d.get(f'{EPA_Y}T{i}') for i in range(1, 5)]
    if all(x is not None for x in qs):
        setp(pc, 'unemp', rnd(sum(qs) / 4, 1))
    setp(pc, 'unempLastQ', rnd(d.get(lastq), 1))

# ---------- ADRH provincial / CCAA aggregates (53689, 53688, 53776) by name ----------
pn = {norm(v): k for k, v in provname.items()}
alias = {'coruna': '15', 'acoruna': '15', 'corunaa': '15', 'palmaslas': '35', 'laspalmas': '35',
         'riojala': '26', 'larioja': '26', 'balearsilles': '07', 'illesbalears': '07'}
CCAA_NAMES = {}
def adrh_agg(t, mapping, ykeys):
    miss = set()
    for r in rows(t):
        ind = r[4]
        if ind not in mapping or r[1] == '' or r[3] != '':
            continue
        v = num(r[6]); y = int(r[5])
        k = mapping[ind]
        if v is None or y != ADRH_Y[ykeys.get(k, k)]:
            continue
        if k == '_esp':
            k, v = 'foreign', 100 - v
        v = int(round(v)) if k.startswith('income') else rnd(v, 1)
        if r[2] == '':
            cn = r[1]
            cc = next((c for c, n in CCAA_REF.items() if norm(n) == norm(cn)), None)
            if cc: setc(cc, k, v)
            else: miss.add(cn)
        else:
            n = norm(r[2]); pc = pn.get(n) or alias.get(n)
            if pc: setp(pc, k, v)
            else: miss.add(r[2])
    if miss: notes.append(f'ADRH tabla {t}: territorios sin casar por nombre: {sorted(miss)}')
CCAA_REF = {'01':'Andalucía','02':'Aragón','03':'Asturias, Principado de','04':'Balears, Illes','05':'Canarias',
 '06':'Cantabria','07':'Castilla y León','08':'Castilla - La Mancha','09':'Cataluña','10':'Comunitat Valenciana',
 '11':'Extremadura','12':'Galicia','13':'Madrid, Comunidad de','14':'Murcia, Región de','15':'Navarra, Comunidad Foral de',
 '16':'País Vasco','17':'Rioja, La','18':'Ceuta','19':'Melilla'}
adrh_agg(53689, {'Renta neta media por persona': 'incomePerson', 'Renta neta media por hogar': 'incomeHousehold',
                 'Mediana de la renta por unidad de consumo': 'incomeMedianUC'}, {})
adrh_agg(53688, {'Índice de Gini': 'gini', 'Distribución de la renta P80/P20': 'p80p20'}, {})
adrh_agg(53776, {'Porcentaje de población de 65 y más años': 'age65', 'Porcentaje de población española': '_esp'},
         {'_esp': 'foreign'})

# ---------- Eurostat edat_lfse_04: tertiary 25-64 by NUTS2 ----------
ej = json.load(open(os.path.join(RAW, 'eurostat_edat_lfse_04.json')))
dims = ej['id']; sizes = ej['size']
idx = {d: {v: k for k, v in ej['dimension'][d]['category']['index'].items()} for d in dims}
best = {}
for flat, val in ej['value'].items():
    flat = int(flat); pos = {}
    for d, s in zip(reversed(dims), reversed(sizes)):
        pos[d] = idx[d][flat % s]; flat //= s
    g = pos['geo']
    if g in NUTS2_CCAA:
        y = int(pos['time'])
        if g not in best or y > best[g][0]:
            best[g] = (y, val)
TER_Y = max(y for y, v in best.values())
for g, (y, v) in best.items():
    if y == TER_Y:
        cc = NUTS2_CCAA[g]
        setc(cc, 'tertiary', rnd(v, 1))
        for pc, c2 in PROV_CCAA.items():
            if c2 == cc:
                setp(pc, 'tertiary', rnd(v, 1))
    else:
        notes.append(f'Eurostat tertiary {g}: último dato {y}, no {TER_Y}; omitido')

# ---------- assemble ----------
gone = sorted(c for c, v in muni.items() if 'pop' not in v)
for c in gone:
    del muni[c]
notes.append(f'Municipios suprimidos/fusionados sin población actual, excluidos: {gone}')
noinc = sorted(c for c, v in muni.items() if 'incomePerson' not in v)
notes.append(f'{len(noinc)} municipios sin renta ADRH (secreto estadístico en municipios muy pequeños o de reciente creación)')
for c in list(muni):
    muni[c] = {k: v for k, v in muni[c].items() if v is not None}
for pc in prov:
    prov[pc]['ccaa'] = PROV_CCAA[pc]
mcount = lambda k: sum(1 for d in muni.values() if k in d)
pcount = lambda k: sum(1 for d in prov.values() if k in d)

U = 'https://www.ine.es/jaxiT3/Tabla.htm?t='
sources = [
 {'id':'ine_padron','name':f'Cifras oficiales de población (Revisión del Padrón municipal) 1996-{POP_Y}','publisher':'INE',
  'url':U+'29005','license':'Aviso legal INE (reutilización con cita de la fuente)','year':POP_Y,'note':'Tabla 29005, población a 1 de enero','curated':False},
 {'id':'ine_adrh','name':'Atlas de Distribución de Renta de los Hogares (ADRH)','publisher':'INE',
  'url':U+'30824','license':'Aviso legal INE (reutilización con cita de la fuente)','year':ADRH_Y['incomePerson'],
  'note':'Tablas 30824 (renta), 37677 (Gini, P80/P20), 30832 (indicadores demográficos); 53689/53688/53776 (agregados prov./CCAA). Fuente fiscal AEAT + haciendas forales','curated':False},
 {'id':'ine_epa','name':'Encuesta de Población Activa: tasas de paro por provincia','publisher':'INE',
  'url':U+'65349','license':'Aviso legal INE (reutilización con cita de la fuente)','year':EPA_Y,
  'note':f'Media de los 4 trimestres de {EPA_Y}; último trimestre disponible {lastq}','curated':False},
 {'id':'ine_idb','name':'Indicadores Demográficos Básicos (provincia)','publisher':'INE',
  'url':U+'77117','license':'Aviso legal INE (reutilización con cita de la fuente)','year':IDB_Y['lifeExp'],
  'note':'Tablas 77117 (esperanza de vida), 67223 (natalidad), 77157 (edad media), 77116 (edad media maternidad)','curated':False},
 {'id':'eurostat_edat','name':'Population by educational attainment level and NUTS 2 region (edat_lfse_04)','publisher':'Eurostat',
  'url':'https://ec.europa.eu/eurostat/databrowser/view/edat_lfse_04/default/table','license':'CC BY 4.0','year':TER_Y,
  'note':'ISCED 5-8, 25-64 años, NUTS2 = CCAA; asignado a cada provincia de la CCAA','curated':False},
]
F = lambda label, unit, level, src, year, desc, **kw: dict(label=label, unit=unit, level=level, source=src, year=year, desc=desc, **kw)
A = ADRH_Y
fields = {
 'pop': F('Población','hab','muni','ine_padron',POP_Y,'Habitantes empadronados a 1 de enero (cifra oficial)'),
 'pop2001': F('Población 2001','hab','muni','ine_padron',2001,'Habitantes empadronados a 1 de enero de 2001'),
 'popChange': F('Variación de población desde 2001','%','muni','ine_padron',POP_Y,f'(pop {POP_Y} − pop 2001) / pop 2001 × 100. Lente España vaciada'),
 'popPeakYear': F('Año de máxima población','año','muni','ine_padron',POP_Y,'Año (1996-%d) con más empadronados'%POP_Y),
 'incomePerson': F('Renta neta media por persona','€','muni','ine_adrh',A['incomePerson'],'Renta neta media por persona (ADRH)'),
 'incomeHousehold': F('Renta neta media por hogar','€','muni','ine_adrh',A['incomeHousehold'],'Renta neta media por hogar (ADRH)'),
 'incomeMedianUC': F('Mediana de renta por unidad de consumo','€','muni','ine_adrh',A['incomeMedianUC'],'Mediana de la renta por unidad de consumo (ADRH)'),
 'gini': F('Índice de Gini','0-100','muni','ine_adrh',A['gini'],'Desigualdad de la renta por unidad de consumo (ADRH); no publicado para municipios pequeños'),
 'p80p20': F('Ratio P80/P20','ratio','muni','ine_adrh',A['p80p20'],'Distribución de la renta P80/P20 (ADRH)'),
 'age65': F('Población de 65 y más años','%','muni','ine_adrh',A['age65'],'Porcentaje de población de 65 y más años (ADRH, indicadores demográficos)'),
 'under18': F('Población menor de 18 años','%','muni','ine_adrh',A['under18'],'Porcentaje de población menor de 18 años (ADRH)'),
 'foreign': F('Población extranjera','%','muni','ine_adrh',A['foreign'],'100 − porcentaje de población de nacionalidad española (ADRH)'),
 'ageMean': F('Edad media','años','muni','ine_adrh',A['ageMean'],'Edad media de la población (ADRH)'),
 'hhSize': F('Tamaño medio del hogar','personas','muni','ine_adrh',A['hhSize'],'Personas por hogar (ADRH)'),
 'hhSingle': F('Hogares unipersonales','%','muni','ine_adrh',A['hhSingle'],'Porcentaje de hogares unipersonales (ADRH)'),
 'unemp': F('Tasa de paro','%','prov','ine_epa',EPA_Y,f'Tasa de paro EPA, media anual {EPA_Y}'),
 'unempLastQ': F('Tasa de paro (último trimestre)','%','prov','ine_epa',int(lastq[:4]),f'Tasa de paro EPA {lastq}'),
 'tertiary': F('Población 25-64 con estudios superiores','%','ccaa','eurostat_edat',TER_Y,'ISCED 5-8, 25-64 años; dato NUTS2 (CCAA) repetido en cada provincia'),
 'lifeExp': F('Esperanza de vida al nacer','años','prov','ine_idb',IDB_Y['lifeExp'],'Ambos sexos'),
 'birthRate': F('Tasa bruta de natalidad','‰','prov','ine_idb',IDB_Y['birthRate'],'Nacimientos por 1000 habitantes'),
 'ageMeanProv': F('Edad media (provincia)','años','prov','ine_idb',IDB_Y['ageMeanProv'],'Edad media de la población a 1 de enero, ambos sexos'),
 'motherAge': F('Edad media a la maternidad','años','prov','ine_idb',IDB_Y['motherAge'],'Todos los órdenes de nacimiento'),
}
cov = {k: (mcount(k) if v['level'] == 'muni' else pcount(k)) for k, v in fields.items()}
for k in ('incomePerson','incomeHousehold','gini','age65','foreign'):
    fields[k]['provAlso'] = True
notes.append(f'Municipios en tabla 29005: {len(pop)}; con población {POP_Y}: {mcount("pop")}. Los que no tienen pop2001 son municipios creados después de 2001.')
notes.append('ADRH cubre también País Vasco y Navarra (datos forales). Gini/P80-P20 municipal sólo se publica para municipios con suficientes observaciones.')
notes.append('Campos prov incomePerson/incomeHousehold/incomeMedianUC/gini/p80p20/age65/foreign proceden de los agregados provinciales/CCAA del ADRH (no son medias de municipios).')
notes.append('tertiary: Eurostat sólo publica NUTS2; nivel ccaa repetido en provincias. Ceuta (ES63) y Melilla (ES64) tienen muestra pequeña y saltan mucho entre años (Ceuta 21,2 en 2023 -> 35,9 en 2024).')
out = {'name':'socio','sources':sources,'fields':fields,'muni':dict(sorted(muni.items())),
       'prov':dict(sorted(prov.items())),'ccaa':dict(sorted(ccaa.items())),'points':{},'notes':notes}
json.dump(cov, open(os.path.join(RAW,'coverage.json'),'w'))
json.dump(out, open(os.path.join(OUT,'socio.json'),'w'), ensure_ascii=False, separators=(',',':'))
print(json.dumps(cov, indent=0)); print('ccaa', {k: sorted(v) for k, v in list(ccaa.items())[:2]}); print('\n'.join(notes))
