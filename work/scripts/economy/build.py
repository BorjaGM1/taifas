"""Build work/out/economy.json from cached raw downloads in work/raw/economy.
Usage: python -I build.py <WORK_DIR>
"""
import csv, json, os, sys, re
from collections import defaultdict

WORK = sys.argv[1]
RAW = os.path.join(WORK, 'raw', 'economy')
OUT = os.path.join(WORK, 'out')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import eurostat as E
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import vintage

notes = []

def num(s):
    s = (s or '').strip().strip('"').strip()
    if s == '' or s in ('..', '.', '-'):
        return None
    if s.startswith('<'):
        return None
    s = s.replace('.', '').replace(',', '.')
    try:
        return float(s)
    except ValueError:
        return None

def rnd(x, sig=4):
    if x is None:
        return None
    if abs(x) >= 1000:
        return int(round(x))
    from math import log10, floor
    if x == 0:
        return 0
    d = sig - int(floor(log10(abs(x)))) - 1
    v = round(x, max(d, 0))
    return int(v) if float(v).is_integer() and abs(v) >= 10 else v

def read_ine_csv(fn):
    with open(os.path.join(RAW, fn), encoding='utf-8-sig', newline='') as f:
        r = csv.reader(f, delimiter=';')
        head = next(r)
        for row in r:
            yield dict(zip(head, row))

# ---------------- code maps ----------------
NUTS3_PROV = {
 'ES111':'15','ES112':'27','ES113':'32','ES114':'36','ES120':'33','ES130':'39','ES211':'01','ES212':'20',
 'ES213':'48','ES220':'31','ES230':'26','ES241':'22','ES242':'44','ES243':'50','ES300':'28','ES411':'05',
 'ES412':'09','ES413':'24','ES414':'34','ES415':'37','ES416':'40','ES417':'42','ES418':'47','ES419':'49',
 'ES421':'02','ES422':'13','ES423':'16','ES424':'19','ES425':'45','ES431':'06','ES432':'10','ES511':'08',
 'ES512':'17','ES513':'25','ES514':'43','ES521':'03','ES522':'12','ES523':'46','ES531':'07','ES532':'07',
 'ES533':'07','ES611':'04','ES612':'11','ES613':'14','ES614':'18','ES615':'21','ES616':'23','ES617':'29',
 'ES618':'41','ES620':'30','ES630':'51','ES640':'52','ES703':'38','ES704':'35','ES705':'35','ES706':'38',
 'ES707':'38','ES708':'35','ES709':'38'}
NUTS2_CCAA = {'ES61':'01','ES24':'02','ES12':'03','ES53':'04','ES70':'05','ES13':'06','ES41':'07','ES42':'08',
 'ES51':'09','ES52':'10','ES43':'11','ES11':'12','ES30':'13','ES62':'14','ES22':'15','ES21':'16','ES23':'17',
 'ES63':'18','ES64':'19'}
PROV_CCAA = {}
for p in ['04','11','14','18','21','23','29','41']: PROV_CCAA[p] = '01'
for p in ['22','44','50']: PROV_CCAA[p] = '02'
PROV_CCAA['33'] = '03'; PROV_CCAA['07'] = '04'
for p in ['35','38']: PROV_CCAA[p] = '05'
PROV_CCAA['39'] = '06'
for p in ['05','09','24','34','37','40','42','47','49']: PROV_CCAA[p] = '07'
for p in ['02','13','16','19','45']: PROV_CCAA[p] = '08'
for p in ['08','17','25','43']: PROV_CCAA[p] = '09'
for p in ['03','12','46']: PROV_CCAA[p] = '10'
for p in ['06','10']: PROV_CCAA[p] = '11'
for p in ['15','27','32','36']: PROV_CCAA[p] = '12'
PROV_CCAA['28'] = '13'; PROV_CCAA['30'] = '14'; PROV_CCAA['31'] = '15'
for p in ['01','20','48']: PROV_CCAA[p] = '16'
PROV_CCAA['26'] = '17'; PROV_CCAA['51'] = '18'; PROV_CCAA['52'] = '19'
assert len(PROV_CCAA) == 52
UNIPROV = {'04':'07','03':'33','06':'39','13':'28','14':'30','15':'31','17':'26','18':'51','19':'52'}

muni = defaultdict(dict); prov = defaultdict(dict); ccaa = defaultdict(dict); nat = {}
fields = {}; sources = []

def F(key, label, unit, level, source, year, desc):
    fields[key] = {'label': label, 'unit': unit, 'level': level, 'source': source, 'year': year, 'desc': desc}

# ---------------- 1a. GDP: INE Contabilidad Regional (provincial) ----------------
GDP_YEAR = vintage.GDP_YEAR
def cre(fn, key, scale):
    out_p, out_c = {}, {}
    for r in read_ine_csv(fn):
        terr = r[list(r.keys())[0]].strip()
        if r['Periodo'] != GDP_YEAR or r['Magnitud'] != 'Valor':
            continue
        v = num(r['Total'])
        if v is None:
            continue
        m = re.match(r'^(\d\d) (.*)$', terr)
        if not m:
            if terr.startswith('Total Nacional'):
                nat[key] = rnd(v * scale)
            continue
        code, name = m.groups()
        if name.upper() == name:  # CCAA rows are upper-case
            out_c[code] = v * scale
            if code in UNIPROV:
                out_p[UNIPROV[code]] = v * scale
        else:
            out_p[code] = v * scale
    return out_p, out_c
gp, gc = cre('cre_82284.csv', 'gdp', 1/1000.0)   # miles de euros -> M€
pp, pc = cre('cre_82285.csv', 'gdpPc', 1.0)
for p, v in gp.items(): prov[p]['gdp'] = rnd(v)
for p, v in pp.items(): prov[p]['gdpPc'] = rnd(v)
for c, v in gc.items(): ccaa[c]['gdp'] = rnd(v)
for c, v in pc.items(): ccaa[c]['gdpPc'] = rnd(v)
sources.append({'id':'ine_cre','name':f'Contabilidad Regional de España (PIB provincial, {GDP_YEAR})','publisher':'INE',
  'url':'https://www.ine.es/jaxiT3/Tabla.htm?t=82284','license':'INE: reutilización con cita de la fuente','year':int(GDP_YEAR),
  'note':'Tablas 82284 (PIB precios corrientes, miles €) y 82285 (PIB per cápita). Provincias uniprovinciales tomadas de la fila de su comunidad.','curated':False})
F('gdp','PIB','M€','prov','ine_cre',int(GDP_YEAR),'Producto interior bruto a precios de mercado, precios corrientes (millones de euros). Tesoro del reino.')
F('gdpPc','PIB per cápita','€/hab','prov','ine_cre',int(GDP_YEAR),'PIB por habitante, precios corrientes. Oro por ciudadano.')
if len(gp) != 52: notes.append(f'PIB INE: {len(gp)} provincias con dato (esperadas 52).')

# ---------------- 1b. GVA & employment by branch (Eurostat NUTS3) ----------------
BR = [('A','agri','Agricultura, ganadería y pesca'),('B-E','ind','Industria (sin construcción)'),('C','manuf','Industria manufacturera'),
      ('F','constr','Construcción'),('G-J','trade','Comercio, transporte, hostelería e info/comunicaciones'),
      ('K-N','biz','Finanzas, inmobiliarias, profesionales y administrativas'),('O-U','pub','AAPP, educación, sanidad, ocio y otros')]
def eu_branch(fn, filt, year):
    rows = [r for r in E.tidy(json.load(open(os.path.join(RAW, fn)))) if r['geo'].startswith('ES') and r['time'] == year and all(r.get(k)==v for k,v in filt.items())]
    pv = defaultdict(lambda: defaultdict(float)); cnt = defaultdict(lambda: defaultdict(int)); es = {}
    for r in rows:
        g = r['geo']
        if g == 'ES':
            es[r['nace_r2']] = r['value']
        elif g in NUTS3_PROV:
            pv[NUTS3_PROV[g]][r['nace_r2']] += r['value']; cnt[NUTS3_PROV[g]][r['nace_r2']] += 1
    return pv, es
def latest_year(fn, filt):
    ys = sorted({r['time'] for r in E.tidy(json.load(open(os.path.join(RAW, fn)))) if r['geo']=='ES300' and r['nace_r2']=='TOTAL' and all(r.get(k)==v for k,v in filt.items())})
    return ys[-1]
GVA_Y = latest_year('gva.json', {'unit':'CP_MEUR'})
EMP_Y = latest_year('emp.json', {'wstatus':'EMP'})
gva, gva_es = eu_branch('gva.json', {'unit':'CP_MEUR'}, GVA_Y)
emp, emp_es = eu_branch('emp.json', {'wstatus':'EMP','unit':'THS'}, EMP_Y)
for kind, data, es, yr, src in [('gva', gva, gva_es, GVA_Y, 'eurostat_gva'), ('emp', emp, emp_es, EMP_Y, 'eurostat_emp')]:
    for code, key, lab in BR:
        nat_sh = es[code] / es['TOTAL']
        nat[f'{kind}Sh_{key}'] = rnd(nat_sh)
        for p, d in data.items():
            if code in d and d.get('TOTAL'):
                sh = d[code] / d['TOTAL']
                prov[p][f'{kind}Sh_{key}'] = rnd(sh)
                prov[p][f'{kind}Lq_{key}'] = rnd(sh / nat_sh, 3)
        what = 'VAB' if kind == 'gva' else 'Empleo'
        F(f'{kind}Sh_{key}', f'{what}: {lab} (cuota)', 'fracción', 'prov', src, int(yr), f'Peso de la rama {code} en el {what} provincial (0-1).')
        F(f'{kind}Lq_{key}', f'{what}: {lab} (cociente de localización)', 'x', 'prov', src, int(yr), f'Cuota provincial / cuota de España en la rama {code}. >1 = especialización.')
for p, d in gva.items():
    if 'TOTAL' in d: prov[p]['gva'] = rnd(d['TOTAL'])
for p, d in emp.items():
    if 'TOTAL' in d: prov[p]['empTot'] = rnd(d['TOTAL'] * 1000)
for p in prov:
    if 'gva' in prov[p] and 'empTot' in prov[p]:
        prov[p]['gvaPerWorker'] = rnd(prov[p]['gva'] * 1e6 / prov[p]['empTot'])
F('gva','VAB total','M€','prov','eurostat_gva',int(GVA_Y),'Valor añadido bruto a precios básicos, precios corrientes. Islas NUTS3 agregadas a provincia.')
F('empTot','Empleo total (contabilidad regional)','personas','prov','eurostat_emp',int(EMP_Y),'Personas ocupadas (concepto de contabilidad nacional, lugar de trabajo).')
F('gvaPerWorker','Productividad aparente','€/ocupado','prov','eurostat_gva',int(GVA_Y),'VAB total / empleo total. Producción por aldeano.')
sources.append({'id':'eurostat_gva','name':'Gross value added at basic prices by NUTS 3 region (nama_10r_3gva)','publisher':'Eurostat',
  'url':'https://ec.europa.eu/eurostat/databrowser/view/nama_10r_3gva/default/table','license':'CC BY 4.0','year':int(GVA_Y),
  'note':'A nivel NUTS3 solo se publican 7 ramas (A, B-E, C, F, G-J, K-N, O-U); el desglose fino (G-I, J, K, L, M_N, O-Q, R-U) solo existe a NUTS2. Baleares (ES531-533) y Canarias (ES703-709) agregadas por islas a provincias 07, 35, 38.','curated':False})
sources.append({'id':'eurostat_emp','name':'Employment by NUTS 3 region (nama_10r_3empers)','publisher':'Eurostat',
  'url':'https://ec.europa.eu/eurostat/databrowser/view/nama_10r_3empers/default/table','license':'CC BY 4.0','year':int(EMP_Y),
  'note':'wstatus=EMP (ocupados totales), miles de personas. Mismas 7 ramas que el VAB.','curated':False})
notes.append(f'VAB/empleo por rama: Eurostat solo publica 7 ramas a nivel NUTS3 (A, B-E, C, F, G-J, K-N, O-U); el desglose más fino pedido (J, K, L, M_N, O-Q, R-U por separado) no existe a nivel provincial. Último año: VAB {GVA_Y}, empleo {EMP_Y}.')

# ---------------- 2. DIRCE: empresas por municipio y actividad ----------------
G = {'Industria':'ind','F Construcción':'constr','Comercio, transporte y hostelería':'comtrhost','J Información y comunicaciones':'ict',
     'K Actividades financieras y de seguros':'fin','L Actividades inmobiliarias':'inmo','MN Actividades profesionales y técnicas':'prof',
     'Educación, sanidad y servicios sociales':'edusan','Otros servicios personales':'otros','Total servicios':'serv','Total':'tot'}
GL = {'ind':'Industria','constr':'Construcción','comtrhost':'Comercio, transporte y hostelería','ict':'Información y comunicaciones',
      'fin':'Actividades financieras y de seguros','inmo':'Actividades inmobiliarias','prof':'Actividades profesionales y técnicas',
      'edusan':'Educación, sanidad y servicios sociales','otros':'Otros servicios personales','serv':'Resto de servicios (sin comercio/transporte/hostelería)'}
DY = vintage.DIRCE_YEAR
mb = defaultdict(dict); pb = defaultdict(dict); nb = {}; seen = set()
for r in read_ine_csv('dirce_4721.csv'):
    if r['Periodo'] != DY: continue
    g = G.get(r['Grupos CNAE'].strip())
    if not g: continue
    v = num(r['Total'])
    m = r['Municipios'].strip(); pr = r['Provincias'].strip()
    if m:
        code = m[:5]; seen.add(code)
        if v is not None: mb[code][g] = v
    elif pr:
        if v is not None: pb[pr[:2]][g] = v
    else:
        if v is not None: nb[g] = v
full = part = 0
for code, d in mb.items():
    if 'tot' not in d or not d['tot']: continue
    o = muni[code]; o['biz'] = int(d['tot'])
    for g in GL:
        if g in d:
            o[f'biz_{g}'] = int(d[g]); o[f'bizSh_{g}'] = rnd(d[g] / d['tot'], 3)
    if 'ict' in d: full += 1
    elif 'ind' in d: part += 1
for p, d in pb.items():
    o = prov[p]; o['biz'] = int(d['tot'])
    for g in GL:
        if g in d:
            o[f'biz_{g}'] = int(d[g]); o[f'bizSh_{g}'] = rnd(d[g] / d['tot'], 4)
for g in GL:
    nat[f'bizSh_{g}'] = rnd(nb[g] / nb['tot'], 4)
nat['biz'] = int(nb['tot'])
F('biz','Empresas activas','empresas','muni','ine_dirce',int(DY),'Número de empresas con sede en el municipio (DIRCE, 1 de enero). Los "ciudadanos" de la ciudad.')
for g, lab in GL.items():
    F(f'biz_{g}', f'Empresas: {lab}', 'empresas', 'muni', 'ine_dirce', int(DY), f'Empresas cuya actividad principal es {lab}.')
    F(f'bizSh_{g}', f'Empresas: {lab} (cuota)', 'fracción', 'muni', 'ine_dirce', int(DY), f'Fracción de las empresas del municipio en {lab}. Cuota nacional en nat.bizSh_{g}.')
sources.append({'id':'ine_dirce','name':f'DIRCE: Empresas por municipio y actividad principal ({DY})','publisher':'INE',
  'url':'https://www.ine.es/jaxiT3/Tabla.htm?t=4721','license':'INE: reutilización con cita de la fuente','year':int(DY),
  'note':'Tabla 4721. INE solo publica el desglose para municipios grandes: 4 grupos (industria, construcción, comercio/transporte/hostelería, resto de servicios) o 9 grupos según tamaño; el resto solo total.','curated':False})
notes.append(f'DIRCE {DY}: {len(seen - {c for c,d in mb.items() if "tot" in d})} municipios con total publicado como "." (no disponible) en la tabla 4721; se omiten.')
notes.append(f'DIRCE {DY}: total de empresas para {sum(1 for c in muni if "biz" in muni[c])} municipios; desglose completo en 9 grupos para {full}; desglose en 4 grupos (ind/constr/comtrhost/serv) para otros {part}; el resto solo total (INE no publica el detalle por secreto estadístico/tamaño). "serv" = servicios excepto comercio, transporte y hostelería.')

# ---------------- 3. Tourism: EOH (hotels) + EOAP (apartments) ----------------
TY = vintage.TOURISM_YEAR
def eot_prov(fn):
    out = defaultdict(lambda: defaultdict(float)); months = defaultdict(set)
    outc = defaultdict(lambda: defaultdict(float))
    for r in read_ine_csv(fn):
        per = r['Periodo']
        if not per.startswith(TY + 'M'): continue
        v = num(r['Total'])
        if v is None: continue
        kind = 'trav' if r['Viajeros y pernoctaciones'].startswith('Viajero') else 'nights'
        res = r['Residencia: Nivel 2'].strip()
        res = 'tot' if res == '' else ('res' if 'España' in res else 'for')
        pr = r['Provincias'].strip(); ca = r['Comunidades y Ciudades Autónomas'].strip()
        if r['Residencia: Nivel 1'].strip() != 'Total': continue
        if pr:
            p = pr[:2]
        elif ca:
            c = ca[:2]
            outc[c][(kind, res)] += v
            if c in ('18', '19'): p = UNIPROV[c]
            else: continue
        else:
            nat.setdefault('_eoh', defaultdict(float))[(kind, res)] += v
            continue
        out[p][(kind, res)] += v; months[p].add(per)
    return out, months, outc
hp, hm, hc = eot_prov('eot_2074.csv')
def put_tour(o, d, pre):
    if ('nights', 'tot') in d:
        o[f'{pre}Nights'] = int(d[('nights', 'tot')]); o[f'{pre}Trav'] = int(d[('trav', 'tot')])
        if d[('trav', 'tot')]:
            o[f'{pre}Stay'] = rnd(d[('nights', 'tot')] / d[('trav', 'tot')], 3)
        if ('nights', 'for') in d and d[('nights', 'tot')]:
            o[f'{pre}ForeignSh'] = rnd(d[('nights', 'for')] / d[('nights', 'tot')], 3)
for p, d in hp.items():
    put_tour(prov[p], d, 'hotel')
    if len(hm[p]) < 12: notes.append(f'EOH provincia {p}: solo {len(hm[p])} meses publicados en {TY}.')
for c, d in hc.items():
    put_tour(ccaa[c], d, 'hotel')
eohn = nat.pop('_eoh', None)
if eohn:
    tmp = {}; put_tour(tmp, eohn, 'hotel'); nat.update(tmp)

def eot_points(fn, pre, label):
    d = defaultdict(lambda: defaultdict(float)); months = defaultdict(set); names = {}
    for r in read_ine_csv(fn):
        per = r['Periodo']
        if not per.startswith(TY + 'M'): continue
        v = num(r['Total'])
        pt = r['Puntos turísticos'].strip(); code = pt[:5]
        if not re.match(r'^\d{5}$', code): continue
        names[code] = pt[6:]
        if v is None: continue
        kind = 'trav' if r['Viajeros y pernoctaciones'].startswith('Viajero') else 'nights'
        res = 'res' if 'España' in r['Residencia'] else 'for'
        d[code][(kind, res)] += v; months[code].add(per)
    part = []
    for code, x in d.items():
        o = muni[code]
        n = x[('nights', 'res')] + x[('nights', 'for')]; t = x[('trav', 'res')] + x[('trav', 'for')]
        o[f'{pre}Nights'] = int(n); o[f'{pre}Trav'] = int(t)
        if t: o[f'{pre}Stay'] = rnd(n / t, 3)
        if n: o[f'{pre}ForeignSh'] = rnd(x[('nights', 'for')] / n, 3)
        o[f'{pre}Months'] = len(months[code])
        if len(months[code]) < 12: part.append(f'{code} {names[code]} ({len(months[code])})')
    notes.append(f'{label} {TY}: {len(d)} puntos turísticos (municipios) con dato; {len(part)} con menos de 12 meses publicados (suma de los meses disponibles, campo {pre}Months): ' + ', '.join(part[:25]) + ('…' if len(part) > 25 else ''))
    miss = sorted(f'{c} {names[c]}' for c in names if c not in d)
    if miss: notes.append(f'{label} {TY}: puntos listados por INE pero con todos los valores ocultos ("."): ' + ', '.join(miss))
    return len(d)
n_hotel_pts = eot_points('eot_2078.csv', 'hotel', 'EOH hoteles')
n_apt_pts = eot_points('eot_2082.csv', 'apt', 'EOAP apartamentos')

# apartments by province (INE only publishes the provinces with most nights)
ap = defaultdict(lambda: defaultdict(float)); am = defaultdict(set)
for r in read_ine_csv('eot_2063.csv'):
    per = r['Periodo']
    if not per.startswith(TY + 'M'): continue
    v = num(r['Total'])
    if v is None: continue
    p = r[list(r.keys())[0]].strip()[:2]
    kind = 'trav' if r['Viajeros y pernoctaciones'].startswith('Viajero') else 'nights'
    res = 'res' if 'España' in r['Residencia'] else 'for'
    ap[p][(kind, res)] += v; am[p].add(per)
n_apt_prov = 0
for p, x in ap.items():
    if len(am[p]) < 12: continue
    n = x[('nights', 'res')] + x[('nights', 'for')]; t = x[('trav', 'res')] + x[('trav', 'for')]
    prov[p]['aptNights'] = int(n); prov[p]['aptTrav'] = int(t)
    if n: prov[p]['aptForeignSh'] = rnd(x[('nights', 'for')] / n, 3)
    n_apt_prov += 1
notes.append(f'EOAP apartamentos por provincia: INE solo publica las provincias con mayor número de pernoctaciones; {n_apt_prov} provincias con los 12 meses de {TY}.')
for pre, lab, lev in [('hotel', 'hoteles', 'prov'), ('apt', 'apartamentos turísticos', 'prov')]:
    src = 'ine_eoh' if pre == 'hotel' else 'ine_eoap'
    F(f'{pre}Nights', f'Pernoctaciones en {lab}', 'noches', lev, src, int(TY), f'Suma anual de pernoctaciones en {lab} ({TY}). Nivel prov y municipios "punto turístico".')
    F(f'{pre}Trav', f'Viajeros en {lab}', 'viajeros', lev, src, int(TY), f'Suma anual de viajeros entrados en {lab} ({TY}).')
    F(f'{pre}ForeignSh', f'Cuota guiri ({lab})', 'fracción', lev, src, int(TY), f'Fracción de pernoctaciones en {lab} de residentes en el extranjero. Índice Guiri.')
    if pre == 'hotel':
        F(f'{pre}Stay', 'Estancia media en hoteles', 'noches', lev, src, int(TY), 'Pernoctaciones / viajeros.')
    F(f'{pre}Months', f'Meses con dato ({lab})', 'meses', 'muni', src, int(TY), 'Meses del año con dato publicado para el punto turístico (12 = año completo).')
F('aptStay', 'Estancia media en apartamentos', 'noches', 'muni', 'ine_eoap', int(TY), 'Pernoctaciones / viajeros (puntos turísticos).')
sources.append({'id':'ine_eoh','name':f'Encuesta de Ocupación Hotelera {TY}','publisher':'INE','url':'https://www.ine.es/jaxiT3/Tabla.htm?t=2074',
  'license':'INE: reutilización con cita de la fuente','year':int(TY),'note':'Tablas 2074 (provincias y CCAA) y 2078 (puntos turísticos). Suma de los 12 meses.','curated':False})
sources.append({'id':'ine_eoap','name':f'Encuesta de Ocupación en Apartamentos Turísticos {TY}','publisher':'INE','url':'https://www.ine.es/jaxiT3/Tabla.htm?t=2082',
  'license':'INE: reutilización con cita de la fuente','year':int(TY),'note':'Tablas 2082 (puntos turísticos) y 2063 (provincias con mayor número de pernoctaciones).','curated':False})

# ---------------- 4. R&D % GDP by CCAA (Eurostat rd_e_gerdreg, from INE) ----------------
rows = [r for r in E.tidy(json.load(open(os.path.join(RAW, 'rd_eurostat.json')))) if r['geo'].startswith('ES')]
RY = max(r['time'] for r in rows if r['geo'] == 'ES30')
for r in rows:
    if r['time'] != RY: continue
    if r['geo'] in NUTS2_CCAA: ccaa[NUTS2_CCAA[r['geo']]]['rd_pct_gdp'] = r['value']
    if r['geo'] == 'ES': nat['rd_pct_gdp'] = r['value']
F('rd_pct_gdp', 'Gasto en I+D (% PIB)', '%', 'ccaa', 'eurostat_rd', int(RY), 'Gasto interno total en I+D sobre el PIB regional. Puntos de Ciencia.')
sources.append({'id':'eurostat_rd','name':'GERD by sector of performance and NUTS 2 region (rd_e_gerdreg)','publisher':'Eurostat (datos INE, Estadística sobre actividades de I+D)',
  'url':'https://ec.europa.eu/eurostat/databrowser/view/rd_e_gerdreg/default/table','license':'CC BY 4.0','year':int(RY),'note':'sectperf=TOTAL, unit=PC_GDP. NUTS2 = CCAA.','curated':False})
notes.append('I+D: la operación INE "Estadística sobre actividades de I+D" no expone sus tablas por la API Tempus (solo los subsectores); se usa Eurostat rd_e_gerdreg, que reproduce los datos del INE.')

# ---------------- 5. SEPE registered unemployment by municipality ----------------
def paro(fn):
    rows = defaultdict(dict); hdr = None
    with open(os.path.join(RAW, fn), encoding='latin-1', newline='') as f:
        r = csv.reader(f, delimiter=';')
        next(r); hdr = [h.strip() for h in next(r)]
        for row in r:
            if len(row) < 10: continue
            rows[row[0]][row[6].strip().zfill(5)] = row
    return hdr, rows
hdr, pr26 = paro('paro_%d.csv' % vintage.SEPE_YEAR)
LM = max(pr26)
lt5 = 0
for code, row in pr26[LM].items():
    v = num(row[8])
    if v is None:
        if row[8].strip().startswith('<'): lt5 += 1
        continue
    muni[code]['unempReg'] = int(v)
    for i, k in [(15, 'unempRegAgri'), (16, 'unempRegInd'), (17, 'unempRegConstr'), (18, 'unempRegServ'), (19, 'unempRegNoJob')]:
        x = num(row[i])
        if x is not None: muni[code][k] = int(x)
# province totals from municipal sums (only exact when no muni is "<5"); use SEPE province sums
psum = defaultdict(int); plt = defaultdict(int)
for code, row in pr26[LM].items():
    v = num(row[8])
    if v is None: plt[code[:2]] += 1
    else: psum[code[:2]] += int(v)
for p, v in psum.items():
    prov[p]['unempReg'] = v
    if plt[p]: prov[p]['unempRegLt5Munis'] = plt[p]
ym = f'{LM[:4]}-{LM[4:]}'
F('unempReg', 'Paro registrado', 'personas', 'muni', 'sepe_paro', int(LM[:4]), f'Demandantes parados registrados en el SEPE, mes {ym}. A nivel provincia = suma de municipios publicados (sin los que tienen "<5").')
for k, lab in [('unempRegAgri','agricultura'),('unempRegInd','industria'),('unempRegConstr','construcción'),('unempRegServ','servicios'),('unempRegNoJob','sin empleo anterior')]:
    F(k, f'Paro registrado: {lab}', 'personas', 'muni', 'sepe_paro', int(LM[:4]), f'Parados registrados del sector {lab}, mes {ym}.')
F('unempRegLt5Munis', 'Municipios con paro "<5"', 'municipios', 'prov', 'sepe_paro', int(LM[:4]), 'Municipios cuyo paro registrado se publica como "<5" y no suman al total provincial.')
sources.append({'id':'sepe_paro','name':f'Paro registrado por municipios ({ym})','publisher':'SEPE','url':'https://sede.sepe.gob.es/es/portaltrabaja/resources/sede/datos_abiertos/datos/Paro_por_municipios_2026_csv.csv',
  'license':'Datos abiertos SEPE (reutilización con cita)','year':int(LM[:4]),'note':'Fichero mensual de datos abiertos; valores "<5" no se publican por secreto estadístico.','curated':False})
notes.append(f'Paro registrado SEPE {ym}: {sum(1 for c in muni if "unempReg" in muni[c])} municipios con dato; {lt5} municipios publicados como "<5" (omitidos).')
notes.append('Afiliados a la Seguridad Social por municipio: no incluido (sin fichero abierto estable localizado en el tiempo disponible).')

# ---------------- write ----------------
muni = {k: v for k, v in sorted(muni.items()) if v}
prov = {k: v for k, v in sorted(prov.items()) if v}
ccaa = {k: v for k, v in sorted(ccaa.items()) if v}
bad = [k for k in muni if not re.match(r'^\d{5}$', k)] + [k for k in prov if k not in PROV_CCAA]
assert not bad, bad
out = {'name': 'economy', 'sources': sources, 'fields': fields, 'muni': muni, 'prov': prov, 'ccaa': ccaa,
       'nat': nat, 'points': {}, 'notes': notes + ['Bloque extra "nat": valores/cuotas de España para calcular cocientes de localización (p. ej. citizens.natShare = nat.bizSh_<grupo>).']}
with open(os.path.join(OUT, 'economy.json'), 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False, separators=(',', ':'))

# coverage summary
cov = defaultdict(lambda: defaultdict(int))
for lev, d in [('muni', muni), ('prov', prov), ('ccaa', ccaa)]:
    for k, v in d.items():
        for fk in v: cov[lev][fk] += 1
json.dump({l: dict(c) for l, c in cov.items()}, open(os.path.join(WORK, 'scripts', 'economy', 'coverage.json'), 'w'), ensure_ascii=False, indent=0)
print('muni', len(muni), 'prov', len(prov), 'ccaa', len(ccaa))
for l, c in cov.items(): print(l, dict(c))
print('\n'.join(notes))
