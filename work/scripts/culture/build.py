"""Build work/out/culture.json + culture.md from cached raw data + curated lists."""
import collections, json, os, re, sys, unicodedata
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from wd import RAW, sparql, point, qid, v
from resolve import search, details
from parse_fiestas import parse as parse_fiestas

WORK = os.path.abspath(os.path.join(HERE, "..", ".."))
OUT = os.path.join(WORK, "out")
notes = []
r4 = lambda x: round(x, 4)

# ---------------------------------------------------------------- 1. muni coords
munis_official = json.load(open(os.path.join(OUT, "munis.json")))["munis"]
# The queries sit next to their use: wd.sparql() answers from work/raw/culture/wd_<name>.json when that cache exists and
# only asks Wikidata when it does not (delete the file to refresh that layer).
rows = sparql("munis", """SELECT ?m ?ine ?coord WHERE { ?m wdt:P772 ?ine . OPTIONAL { ?m wdt:P625 ?coord . } }""")
muni = {}
for x in rows:
    ine = x["ine"]["value"]
    if len(ine) != 5 or not ine.isdigit():
        continue
    c = point(v(x, "coord"))
    q = qid(x["m"]["value"])
    cur = muni.get(ine)
    if cur is None or ("wd_lon" not in cur and c):
        muni[ine] = {"wd_id": q}
        if c:
            muni[ine].update(wd_lon=r4(c[0]), wd_lat=r4(c[1]))
n_coord = sum(1 for k, d in muni.items() if "wd_lon" in d and k in munis_official)
missing = [k for k in munis_official if k not in muni or "wd_lon" not in muni[k]]
notes.append(f"Coordenadas Wikidata (P625) para {n_coord} de {len(munis_official)} municipios INE; "
             f"sin coordenada: {', '.join(missing) or 'ninguno'}.")
extra = [k for k in muni if k not in munis_official]
if extra:
    notes.append(f"{len(extra)} códigos P772 de Wikidata no están en munis.json (municipios extintos/fusionados); se incluyen igualmente.")

# ---------------------------------------------------------------- name lookup
def norm(s):
    s = unicodedata.normalize("NFD", s.lower())
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    return re.sub(r"[^a-z0-9 ]", " ", s).split()

name_idx = collections.defaultdict(set)
def add_name(n, code):
    for part in n.split("/"):
        part = part.strip()
        m = re.match(r"^(.*), (el|la|los|las|a|o|os|as|l'|les|els|lo)$", part, flags=re.I)
        if m:
            part = f"{m.group(2)} {m.group(1)}"
        name_idx[" ".join(norm(part))].add(code)
for code, d in munis_official.items():
    add_name(d["name"], code)
for x in sparql("muni_labels", """SELECT ?m ?ine ?l WHERE { ?m wdt:P772 ?ine . FILTER(STRLEN(?ine)=5)
  ?m rdfs:label ?l . FILTER(LANG(?l)="es") }"""):
    ine = x["ine"]["value"]
    if ine in munis_official:
        add_name(x["l"]["value"], ine)

def find(name, prov=None):
    cands = name_idx.get(" ".join(norm(name)), set())
    if prov:
        cands = {c for c in cands if c[:2] == prov}
    if len(cands) == 1:
        return next(iter(cands))
    return None

def muni_point(code):
    d = muni.get(code, {})
    if "wd_lon" in d:
        return d["wd_lon"], d["wd_lat"]
    o = munis_official[code]
    return r4(o["lon"]), r4(o["lat"])

# ---------------------------------------------------------------- 3. BIC counts
# heritage designations counted as BIC: Q23712 and the three other national/regional ones that had most items in Spain
BIC_Q = "VALUES ?h { wd:Q23712 wd:Q1019352 wd:Q66087628 wd:Q26932982 } ?b wdt:P1435 ?h ."
# 1: the item sits in a municipality; 2: it sits one level below (a village, a district) of a municipality
pairs = (sparql("bic_pairs1", "SELECT ?b ?ine WHERE { %s ?b wdt:P131 ?m . ?m wdt:P772 ?ine . }" % BIC_Q) +
         sparql("bic_pairs2", "SELECT ?b ?ine WHERE { %s ?b wdt:P131 ?x . FILTER NOT EXISTS { ?x wdt:P772 [] } "
                              "?x wdt:P131 ?m . ?m wdt:P772 ?ine . }" % BIC_Q))
bic_items = collections.defaultdict(set)
for x in pairs:
    bic_items[x["ine"]["value"]].add(x["b"]["value"])
bic_total = int(sparql("bic_total", "SELECT (COUNT(DISTINCT ?b) AS ?n) WHERE { %s ?b wdt:P17 wd:Q29 . }" % BIC_Q)[0]["n"]["value"])
located = set().union(*bic_items.values())
for ine, s in bic_items.items():
    muni.setdefault(ine, {})["bic"] = len(s)
n_bic = sum(1 for k in bic_items if k in munis_official)
notes.append(f"BIC: {bic_total} elementos en Wikidata con P1435 = BIC (Q23712), BCIN catalán (Q1019352), BIC Navarra "
             f"(Q66087628) o BIC genérico (Q26932982); {len(located)} localizados en un municipio vía P131 (1-2 niveles). "
             f"{n_bic} municipios con ≥1. Cobertura de Wikidata incompleta frente al Registro General de BIC del Ministerio de Cultura: "
             "usar como índice relativo, no como recuento oficial. Municipios sin dato = 0 o desconocido.")

# ---------------------------------------------------------------- 2. UNESCO
MAIN = {  # whs id -> (qid used, nice Spanish name override or None, spain year override or None)
    "310": ("Q899302", None, None), "311": ("Q15728389", None, None), "312": ("Q10588848", None, None),
    "313": ("Q10749904", "Centro histórico de Córdoba", None), "314": ("Q9603543", None, None),
    "316": ("Q744420", "Catedral de Burgos", None), "318": ("Q5821857", None, None),
    "320": ("Q921745", None, None), "347": ("Q12386144", "Ciudad vieja de Santiago de Compostela", None),
    "348": ("Q15839120", None, None), "378": ("Q64861487", None, None), "379": ("Q17255635", None, None),
    "380": ("Q464942", "Parque Nacional de Garajonay", None), "381": ("Q12156631", None, None),
    "383": ("Q9709444", None, None), "384": ("Q9757828", "Ciudad vieja de Cáceres", None),
    "417": ("Q52631", "Ibiza, biodiversidad y cultura", 1999), "518": ("Q645157", None, None),
    "522": ("Q15831671", None, None), "664": ("Q15233334", None, None), "665": ("Q750248", None, None),
    "669": ("Q39081159", None, None), "685": ("Q463141", None, None), "773": ("Q3411434", "Pirineos - Monte Perdido", None),
    "781": ("Q15965460", None, None), "782": ("Q588009", "Lonja de la Seda de Valencia", None),
    "803": ("Q696803", "Las Médulas", None), "804": ("Q64955212", None, None), "805": ("Q2284354", "Monasterios de San Millán de Yuso y Suso", None),
    "866": ("Q39258498", None, None), "874": ("Q1975533", None, None), "875": ("Q3119914", None, None),
    "876": ("Q47531644", None, None), "929": ("Q54898", None, None), "930": ("Q930784", None, None),
    "987": ("Q2733427", None, None), "988": ("Q1091515", "Iglesias románicas catalanas del Valle de Boí", None),
    "989": ("Q923894", None, None), "1044": ("Q6057341", None, None),
    "1133": ("Q156011", "Hayedos primarios de Europa (componentes españoles)", 2017),
    "1217": ("Q331996", "Puente de Vizcaya", None), "1258": ("Q715124", None, None), "1312": ("Q245151", None, None),
    "1313": ("Q3370031", "Patrimonio del mercurio: Almadén (e Idrija)", None), "1371": ("Q64860434", None, None),
    "1501": ("Q97633694", "Sitio de los Dólmenes de Antequera", None), "1528": ("Q64990632", None, None),
    "1560": ("Q211252", "Ciudad califal de Medina Azahara", None), "1578": ("Q55495511", "Risco Caído y montañas sagradas de Gran Canaria", None),
    "1618": ("Q107675480", None, None),
}
# point overrides where Wikidata's coordinate is outside Spain or for a transnational site
PT_OVERRIDE = {"1313": ("Almadén", "13"),  # Almadén
               "1133": ("Montejo de la Sierra", "28")}  # Hayedo de Montejo
YEAR_FIX = {"1618": 2021, "1258": 2007}
qs = [m[0] for m in MAIN.values()]
det = sparql("unesco_detail", """SELECT ?s ?sLabel ?crit ?critLabel ?start ?coord WHERE { VALUES ?s { %s }
  OPTIONAL { ?s wdt:P2614 ?crit . }
  OPTIONAL { ?s p:P1435 ?st . ?st ps:P1435 wd:Q9259 . OPTIONAL { ?st pq:P580 ?start . } }
  OPTIONAL { ?s wdt:P625 ?coord . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "es,en". } }""" % " ".join("wd:" + q for q in sorted(set(qs))))
info = collections.defaultdict(lambda: {"crit": set(), "start": set(), "coord": [], "label": None})
for x in det:
    q = qid(x["s"]["value"]); d = info[q]; d["label"] = x["sLabel"]["value"]
    if "crit" in x: d["crit"].add(x["critLabel"]["value"])
    if "start" in x: d["start"].add(int(x["start"]["value"][:4]))
    c = point(v(x, "coord"))
    if c and c not in d["coord"]: d["coord"].append(c)
ROMAN = {"(i)": 1, "(ii)": 2, "(iii)": 3, "(iv)": 4, "(v)": 5, "(vi)": 6, "(vii)": 7, "(viii)": 8, "(ix)": 9, "(x)": 10}
CRIT_FIX = {"417": {2, 3, 4, 9, 10}}
# parts
ids_rows = sparql("unesco_ids", """SELECT ?s ?sLabel ?whs ?coord ?parent WHERE { ?s wdt:P757 ?whs . ?s wdt:P17 wd:Q29 .
  OPTIONAL { ?s wdt:P625 ?coord . }
  OPTIONAL { ?s wdt:P361 ?parent . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "es,en". } }""")
parts = {}
for x in ids_rows:
    w = x["whs"]["value"]
    m = re.match(r"^(\d+)(?:bis|ter|quater)?-(\d+)", w)
    c = point(v(x, "coord"))
    if not m or not c:
        continue
    if not (-19 < c[0] < 5 and 27 < c[1] < 44.5):
        continue
    q = qid(x["s"]["value"])
    parts.setdefault(q, [r4(c[0]), r4(c[1]), x["sLabel"]["value"], m.group(1), w])
nparts = collections.Counter(p[3] for p in parts.values())
unesco_items = []
for wid, (q, nice, yfix) in sorted(MAIN.items(), key=lambda kv: int(kv[0])):
    d = info[q]
    crit = CRIT_FIX.get(wid) or {ROMAN[c] for c in d["crit"] if c in ROMAN}
    typ = ("mixto" if any(c <= 6 for c in crit) and any(c >= 7 for c in crit)
           else "natural" if crit and all(c >= 7 for c in crit) else "cultural")
    year = yfix or YEAR_FIX.get(wid) or (min(d["start"]) if d["start"] else None)
    if wid in PT_OVERRIDE:
        lon, lat = muni_point(find(*PT_OVERRIDE[wid]))
    else:
        lon, lat = r4(d["coord"][0][0]), r4(d["coord"][0][1])
    name = nice or d["label"]
    name = name[0].upper() + name[1:]
    unesco_items.append([lon, lat, name, typ, year, int(wid), nparts.get(wid, 0), q])
notes.append(f"UNESCO: {len(unesco_items)} bienes Patrimonio Mundial con participación española (IDs WHC distintos vía Wikidata P757). "
             "whc.unesco.org bloquea descargas automáticas (Cloudflare 403), así que tipo se deriva de los criterios (P2614) y año de P1435/P580. "
             "Para bienes transnacionales el punto se sitúa en España (Almadén; Hayedo de Montejo para los hayedos, año = extensión española 2017). "
             f"Capa 'unescoParts': {len(parts)} componentes con coordenadas en España (P757 'NNN-xxx').")

# ---------------------------------------------------------------- 4. National parks
OAPN = {  # Wikidata QID -> (short name, visitors 2025, wonder id). The id is frozen (it was the rank by visitors in 2025):
    # never renumber; a new park gets a new id (see work/out/ids.lock.json)
    "Q48567": ("Picos de Europa", 1565899, "w_pn_2"), "Q741610": ("Ordesa y Monte Perdido", 669752, "w_pn_6"),
    "Q715124": ("Teide", 5113021, "w_pn_0"), "Q23988114": ("Caldera de Taburiente", 401117, "w_pn_10"),
    "Q1470066": ("Aigüestortes i Estany de Sant Maurici", 606584, "w_pn_7"), "Q463141": ("Doñana", 196916, "w_pn_12"),
    "Q1520216": ("Tablas de Daimiel", 203275, "w_pn_11"), "Q1480521": ("Timanfaya", 1403875, "w_pn_3"),
    "Q464942": ("Garajonay", 1365199, "w_pn_4"), "Q1968721": ("Archipiélago de Cabrera", 69599, "w_pn_15"),
    "Q117583": ("Cabañeros", 85953, "w_pn_13"), "Q1969050": ("Sierra Nevada", 747805, "w_pn_5"),
    "Q1628126": ("Islas Atlánticas de Galicia", 491009, "w_pn_8"), "Q1968939": ("Monfragüe", 441129, "w_pn_9"),
    "Q1324805": ("Sierra de Guadarrama", 2367200, "w_pn_1"), "Q1420336": ("Sierra de las Nieves", 81950, "w_pn_14"),
}
DECL = {"Q1420336": 2021}
np_rows = sparql("natparks", """SELECT ?p ?pLabel ?coord ?inc ?area WHERE { ?p wdt:P31/wdt:P279* wd:Q46169 . ?p wdt:P17 wd:Q29 .
  OPTIONAL { ?p wdt:P625 ?coord . } OPTIONAL { ?p wdt:P571 ?inc . } OPTIONAL { ?p wdt:P2046 ?area . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "es,en". } }""")
np_items, seen = [], set()
for x in np_rows:
    q = qid(x["p"]["value"])
    if q not in OAPN or q in seen:
        continue
    seen.add(q)
    c = point(v(x, "coord"))
    name, vis, wid = OAPN[q]
    inc = DECL.get(q) or (int(v(x, "inc")[:4]) if v(x, "inc") else None)
    full = ("Parque Nacional del " + name) if name in ("Teide",) else ("Parque Nacional de las " + name) if name.startswith(("Tablas", "Islas")) else ("Parque Nacional del " + name) if name.startswith("Archipiélago") else ("Parque Nacional de " + name)
    np_items.append([r4(c[0]), r4(c[1]), full, vis, 2025, inc, wid])
np_items.sort(key=lambda r: -r[3])
assert len(np_items) == 16, len(np_items)
notes.append(f"Parques nacionales: 16/16, visitantes 2025 del informe OAPN 'Visitantes a los Parques Nacionales Españoles. Año 2025' "
             f"(total Red {sum(r[3] for r in np_items):,} ≈ 15.810.283 publicado). Coordenadas Wikidata; Sierra de las Nieves declarado PN en 2021.".replace(",", "."))

# ---------------------------------------------------------------- 5. Top visited (curated)
TOP = [  # name, qid, visitors, year, kind, source note, wonder id (frozen: never renumber, see work/out/ids.lock.json)
    ("Templo Expiatorio de la Sagrada Família", "Q48435", 4833658, 2024, "monumento", "Junta Constructora de la Sagrada Família, memoria 2024 (sagradafamilia.org/en/report)", "w_top_0"),
    ("Park Güell", "Q212867", 4400000, 2023, "monumento", "BSM/Ajuntament de Barcelona, nota 'Park Güell closes out 2023 with 4.4 million visitors' (cifra redondeada)", "w_top_1"),
    ("Museo Nacional del Prado", "Q160112", 3457057, 2024, "museo", "Museo del Prado, balance 2024 (sede Villanueva; EFE 02/01/2025)", "w_top_2"),
    ("Alhambra y Generalife", "Q47476", 2726871, 2025, "monumento", "Patronato de la Alhambra y Generalife, Memoria 2025", "w_top_3"),
    ("Mezquita-Catedral de Córdoba", "Q33200", 2191731, 2025, "monumento", "Cabildo Catedral de Córdoba, balance 2025 (El Debate, 10/03/2026)", "w_top_4"),
    ("Museo Nacional Centro de Arte Reina Sofía", "Q460889", 1601732, 2025, "museo", "Museo Reina Sofía, nota de prensa visitantes 2025 (sede principal)", "w_top_5"),
    ("Palacio Real de Madrid", "Q171517", 1563869, 2024, "monumento", "Patrimonio Nacional, balance 2024", "w_top_6"),
    ("Museo Guggenheim Bilbao", "Q179199", 1301343, 2024, "museo", "Museo Guggenheim Bilbao, balance 2024", "w_top_7"),
    ("Museo Nacional Thyssen-Bornemisza", "Q176251", 951821, 2024, "museo", "Museo Thyssen, balance 2024 (EFE 02/01/2025)", "w_top_8"),
    ("Teatro-Museo Dalí (Figueres)", "Q1143722", 760794, 2024, "museo", "Fundació Gala-Salvador Dalí, memoria 2024", "w_top_9"),
    ("Real Alcázar de Sevilla", "Q498261", None, None, "monumento", "sin cifra anual reciente verificada", "w_top_10"),
    ("Catedral de Santiago de Compostela", "Q205136", None, None, "monumento", "sin cifra anual verificada", "w_top_11"),
    ("Teleférico del Teide", "Q1606147", None, None, "moderna", "sin cifra anual verificada", "w_top_12"),
    ("Casa Batlló", "Q461371", None, None, "monumento", "sin cifra anual verificada", "w_top_13"),
    ("Ciudad de las Artes y las Ciencias", "Q239935", None, None, "moderna", "sin cifra anual verificada", "w_top_14"),
    ("Acueducto de Segovia", "Q244947", None, None, "monumento", "acceso libre, sin taquilla: no hay recuento de visitantes", "w_top_15"),
]
dt = details("top_visited", [t[1] for t in TOP])
top_items = []
for name, q, vis, yr, kind, src, wid in TOP:
    c = dt[q]["coords"][0]
    top_items.append([r4(c[0]), r4(c[1]), name, vis, yr, kind, src, wid])
notes.append("topVisited: cifras curadas de memorias/notas oficiales de cada institución (año indicado por item); "
             f"{sum(1 for t in TOP if t[2])} con cifra, {sum(1 for t in TOP if not t[2])} a null por no tener dato publicado verificable. "
             "Años distintos entre items: no comparar al detalle.")

# ---------------------------------------------------------------- 6. LaLiga 2025-26
LIGA = [  # club, stadium display name, stadium qid, wonder id (frozen: never renumber, see work/out/ids.lock.json)
    ("Deportivo Alavés", "Mendizorroza", "Q1369390", "w_estadio_0"), ("Athletic Club", "San Mamés", "Q182864", "w_estadio_1"),
    ("Atlético de Madrid", "Riyadh Air Metropolitano", "Q1369687", "w_estadio_2"), ("FC Barcelona", "Spotify Camp Nou", "Q159848", "w_estadio_3"),
    ("RC Celta", "Abanca-Balaídos", "Q1326578", "w_estadio_4"), ("Elche CF", "Martínez Valero", "Q953600", "w_estadio_5"),
    ("RCD Espanyol", "RCDE Stadium", "Q473223", "w_estadio_6"), ("Getafe CF", "Coliseum", "Q929109", "w_estadio_7"),
    ("Girona FC", "Montilivi", "Q2097709", "w_estadio_8"), ("Levante UD", "Ciutat de València", "Q1122715", "w_estadio_9"),
    ("RCD Mallorca", "Son Moix", "Q276163", "w_estadio_10"), ("CA Osasuna", "El Sadar", "Q735783", "w_estadio_11"),
    ("Rayo Vallecano", "Estadio de Vallecas", "Q983806", "w_estadio_12"), ("Real Betis", "La Cartuja (provisional)", "Q368737", "w_estadio_13"),
    ("Real Madrid", "Santiago Bernabéu", "Q164027", "w_estadio_14"), ("Real Oviedo", "Carlos Tartiere", "Q1369536", "w_estadio_15"),
    ("Real Sociedad", "Reale Arena (Anoeta)", "Q917845", "w_estadio_16"), ("Sevilla FC", "Ramón Sánchez-Pizjuán", "Q275429", "w_estadio_17"),
    ("Valencia CF", "Mestalla", "Q202762", "w_estadio_18"), ("Villarreal CF", "Estadio de la Cerámica", "Q741157", "w_estadio_19"),
]
cap_rows = sparql("stadium_caps", """
SELECT ?s ?cap ?rank ?date WHERE { VALUES ?s { %s }
  ?s p:P1083 ?st . ?st ps:P1083 ?cap ; wikibase:rank ?rank .
  OPTIONAL { ?st pq:P585 ?date . } }""" % " ".join("wd:" + l[2] for l in LIGA))
caps = collections.defaultdict(list)
for x in cap_rows:
    rank = x["rank"]["value"].rsplit("#", 1)[1]
    if rank == "DeprecatedRank":
        continue
    caps[qid(x["s"]["value"])].append((rank == "PreferredRank", v(x, "date") or "", float(x["cap"]["value"])))
dl = details("laliga_stadiums", [l[2] for l in LIGA])
liga_items = []
for club, stad, q, wid in LIGA:
    c = dl[q]["coords"][0]
    cs = sorted(caps.get(q, []), reverse=True)
    cap = int(cs[0][2]) if cs else None
    liga_items.append([r4(c[0]), r4(c[1]), club, stad, cap, wid])
notes.append("LaLiga 2025-26: 20 clubes (curado). Estadio y coordenadas de Wikidata; aforo = P1083 (rango preferente o el más reciente). "
             "El Betis juega 2025-26 en La Cartuja por obras del Villamarín; el Barça volvió al Camp Nou en noviembre de 2025 con aforo parcial "
             "(el aforo de Wikidata es el nominal del proyecto).")

# ---------------------------------------------------------------- 7. Wine DOs (curated main towns)
WINE = [  # DO, category, main town, prov
    ("Rioja", "DOCa", "Haro", "26"), ("Priorat", "DOQ", "Gratallops", "43"),
    ("Condado de Huelva", "DO", "Bollullos Par del Condado", "21"), ("Granada", "DO", "Granada", "18"),
    ("Jerez-Xérès-Sherry", "DO", "Jerez de la Frontera", "11"), ("Manzanilla-Sanlúcar de Barrameda", "DO", "Sanlúcar de Barrameda", "11"),
    ("Málaga", "DO", "Málaga", "29"), ("Sierras de Málaga", "DO", "Ronda", "29"), ("Montilla-Moriles", "DO", "Montilla", "14"),
    ("Calatayud", "DO", "Calatayud", "50"), ("Campo de Borja", "DO", "Borja", "50"), ("Cariñena", "DO", "Cariñena", "50"),
    ("Somontano", "DO", "Barbastro", "22"), ("Binissalem", "DO", "Binissalem", "07"), ("Pla i Llevant", "DO", "Felanitx", "07"),
    ("Abona", "DO", "Granadilla de Abona", "38"), ("El Hierro", "DO", "Valverde", "38"), ("Gran Canaria", "DO", "Santa Brígida", "35"),
    ("La Gomera", "DO", "Vallehermoso", "38"), ("La Palma", "DO", "Fuencaliente de la Palma", "38"), ("Lanzarote", "DO", "San Bartolomé", "35"),
    ("Tacoronte-Acentejo", "DO", "Tacoronte", "38"), ("Valle de Güímar", "DO", "Güímar", "38"),
    ("Valle de La Orotava", "DO", "La Orotava", "38"), ("Ycoden-Daute-Isora", "DO", "Icod de los Vinos", "38"),
    ("Almansa", "DO", "Almansa", "02"), ("La Mancha", "DO", "Alcázar de San Juan", "13"), ("Valdepeñas", "DO", "Valdepeñas", "13"),
    ("Méntrida", "DO", "Méntrida", "45"), ("Mondéjar", "DO", "Mondéjar", "19"), ("Uclés", "DO", "Uclés", "16"),
    ("Manchuela", "DO", "Motilla del Palancar", "16"), ("Ribera del Júcar", "DO", "Villanueva de la Jara", "16"),
    ("Arlanza", "DO", "Lerma", "09"), ("Arribes", "DO", "Fermoselle", "49"), ("Bierzo", "DO", "Cacabelos", "24"),
    ("Cigales", "DO", "Cigales", "47"), ("León", "DO", "Valencia de Don Juan", "24"), ("Ribera del Duero", "DO", "Aranda de Duero", "09"),
    ("Rueda", "DO", "Rueda", "47"), ("Tierra del Vino de Zamora", "DO", "Zamora", "49"), ("Toro", "DO", "Toro", "49"),
    ("Alella", "DO", "Alella", "08"), ("Conca de Barberà", "DO", "Montblanc", "43"), ("Costers del Segre", "DO", "Lleida", "25"),
    ("Empordà", "DO", "Figueres", "17"), ("Montsant", "DO", "Falset", "43"), ("Penedès", "DO", "Vilafranca del Penedès", "08"),
    ("Pla de Bages", "DO", "Manresa", "08"), ("Tarragona", "DO", "Tarragona", "43"), ("Terra Alta", "DO", "Gandesa", "43"),
    ("Cava", "DO", "Sant Sadurní d'Anoia", "08"), ("Ribera del Guadiana", "DO", "Almendralejo", "06"),
    ("Monterrei", "DO", "Verín", "32"), ("Rías Baixas", "DO", "Cambados", "36"), ("Ribeira Sacra", "DO", "Monforte de Lemos", "27"),
    ("Ribeiro", "DO", "Ribadavia", "32"), ("Valdeorras", "DO", "O Barco de Valdeorras", "32"),
    ("Vinos de Madrid", "DO", "Arganda del Rey", "28"), ("Bullas", "DO", "Bullas", "30"), ("Jumilla", "DO", "Jumilla", "30"),
    ("Yecla", "DO", "Yecla", "30"), ("Navarra", "DO", "Olite", "31"), ("Arabako Txakolina - Chacolí de Álava", "DO", "Amurrio", "01"),
    ("Bizkaiko Txakolina - Chacolí de Bizkaia", "DO", "Bakio", "48"), ("Getariako Txakolina - Chacolí de Getaria", "DO", "Getaria", "20"),
    ("Alicante", "DO", "Alicante", "03"), ("Utiel-Requena", "DO", "Utiel", "46"), ("Valencia", "DO", "Valencia", "46"),
]
wine_items, unresolved = [], []
for do, cat, town, prov in WINE:
    code = find(town, prov)
    if not code:
        unresolved.append(f"{do}->{town}"); continue
    lon, lat = muni_point(code)
    wine_items.append([lon, lat, do, cat, munis_official[code]["name"], code])
if unresolved:
    notes.append("doWine sin resolver: " + "; ".join(unresolved))
notes.append(f"doWine: {len(wine_items)} DOP vínicas (DO/DOCa) según es.wikipedia 'Anexo:Vinos de España' (lista basada en el buscador DOP del MAPA, revisión ~2016; "
             "pueden faltar DO más recientes y se omiten Vinos de Pago, Vinos de Calidad, IGP y la DO 'Cataluña' de ámbito regional). "
             "El punto es una localidad de referencia curada de la zona (no el polígono de la DO).")

# ---------------------------------------------------------------- doJamon
JAMON = [("Guijuelo", "DOP", "Guijuelo", "37"), ("Jamón de Jabugo", "DOP", "Jabugo", "21"),
         ("Dehesa de Extremadura", "DOP", "Montánchez", "10"), ("Los Pedroches", "DOP", "Pozoblanco", "14"),
         ("Jamón de Teruel / Paleta de Teruel", "DOP", "Teruel", "44"), ("Jamón de Trevélez", "IGP", "Trevélez", "18")]
jamon_items = []
for n, cat, town, prov in JAMON:
    code = find(town, prov)
    lon, lat = muni_point(code)
    jamon_items.append([lon, lat, n, cat, munis_official[code]["name"], code])
notes.append("doJamon: 5 DOP + IGP Trevélez (curado); Dehesa de Extremadura abarca dehesas de Badajoz y Cáceres, el punto (Montánchez) es solo referencia.")

# ---------------------------------------------------------------- 8. Fiestas FITI
ALIAS = {"Ginzo de Limia": "Xinzo de Limia", "Vivero": "Viveiro", "Puenteareas": "Ponteareas", "Bayona": "Baiona",
         "Carballino": "O Carballiño", "La Coruña": "A Coruña", "Onteniente": "Ontinyent", "Sabucedo": "A Estrada",
         "Arriondas y Ribadesella": "Ribadesella", "Baza y Guadix": "Baza", "Valle del Ambroz": "Hervás",
         "Albalate del Arzobispo": "Alcañiz", "Orense": None}
MONTH_FIX = {"Procesión del Domingo de Ramos de Elche": "marzo/abril", "La Noche de los Tambores": "marzo/abril",
             "Romería de El Rocío": "mayo/junio", "Feria de Abril": "abril/mayo", "Feria del Caballo": "abril/mayo",
             "Guerras Cántabras": "agosto/septiembre", "Otoño Mágico": "octubre/noviembre"}
NAME_FIX = {"Moros y Cristianos": "Moros y Cristianos de Ontinyent", "Fallas": "Fallas de Valencia",
            "Sanfermines": "Sanfermines (Pamplona)", "Tomatina": "La Tomatina (Buñol)"}
fiestas_items, fz_unres = [], []
for f in parse_fiestas():
    name = NAME_FIX.get(f["name"].rstrip("|"), f["name"].rstrip("|"))
    town = f["town"].split(",")[0].strip()
    town = ALIAS.get(town, town) or town
    code = find(town)
    if code is None and "(" in f["town"]:
        pn = f["town"].split("(")[-1].rstrip(")").strip()
        prov = next((k for k, nm in json.load(open(os.path.join(OUT, "munis.json")))["provs"].items()
                     if " ".join(norm(pn)) in " ".join(norm(nm.replace("/", " ")))), None)
        code = find(town, prov) if prov else None
    if code:
        lon, lat = muni_point(code)
    elif f["coord"]:
        lon, lat = f["coord"]; fz_unres.append(town)
    else:
        fz_unres.append(town + "(sin punto)"); continue
    month = MONTH_FIX.get(f["name"], f["month"])
    fiestas_items.append([lon, lat, name, f["town"].replace(", (", " (").replace("·", ""), month, f["declared"], code])
notes.append(f"fiestas: {len(fiestas_items)} Fiestas de Interés Turístico Internacional (lista de es.wikipedia con referencia BOE por fiesta, "
             "consultada nov-2026; incluye declaraciones hasta 2026). Mes aproximado derivado de la fecha de celebración; "
             "punto = coordenada Wikidata del municipio sede (para fiestas multi-municipio, uno representativo)."
             + (f" Sin municipio resuelto (coord. de Wikipedia): {', '.join(fz_unres)}." if fz_unres else ""))

# ---------------------------------------------------------------- 9. Meme spots (curated)
# every place carries its Wikidata id: looking one up by name at build time (resolve.search) answered nothing on a clean
# rebuild, and a search's first hit can change
MEME = [  # name, ("muni", code-name, prov) | ("wd", qid), flavor, wonder id (frozen: never renumber, see work/out/ids.lock.json)
    ("Benidorm", ("muni", "Benidorm", "03"), "El skyline más vertical del Mediterráneo: rascacielos, sol y guiris en chanclas.", "w_meme_0"),
    ("Teruel", ("muni", "Teruel", "44"), "Sí, Teruel existe. Y tiene torres mudéjares Patrimonio Mundial, jamón con DOP y los Amantes.", "w_meme_1"),
    ("Puerta del Sol · Kilómetro 0", ("wd", "Q427163", None), "Kilómetro 0 de las carreteras radiales. Aquí empieza todo, incluidas las uvas de Nochevieja.", "w_meme_2"),
    ("Molinos de Consuegra", ("wd", "Q612222", None), "Gigantes, dijo Don Quijote. Molinos, dice el GPS.", "w_meme_3"),
    ("Isla de los Faisanes", ("wd", "Q373767", None), "Condominio hispano-francés: cambia de país cada seis meses. Custodia compartida nivel Estado.", "w_meme_4"),
    ("Llívia", ("muni", "Llívia", "17"), "Pueblo español completamente rodeado de Francia. Exclave nivel jefe final.", "w_meme_5"),
    ("Punta de Tarifa", ("wd", "Q850202", None), "El punto más al sur de la Europa continental. Viento incluido, kitesurf opcional.", "w_meme_6"),
    ("Cabo Finisterre", ("wd", "Q1136198", None), "Finis Terrae: el fin del mundo según los romanos y última parada de muchos peregrinos.", "w_meme_7"),
    ("Desierto de Tabernas", ("wd", "Q939811", None), "Lo más parecido a un desierto en Europa. Aquí se rodaron spaghetti westerns: ¿Almería o Arizona?", "w_meme_8"),
    ("Grazalema", ("muni", "Grazalema", "11"), "Uno de los rincones más lluviosos de la Península. En Cádiz. Sí, en el sur. Llévate paraguas.", "w_meme_9"),
    ("Tavernes Blanques · sede de Mercadona", ("muni", "Tavernes Blanques", "46"), "Aquí está la sede central de Mercadona. Lugar de peregrinación para fans del súper.", "w_meme_10"),
    ("El Puerto de Santa María · cuna del toro", ("muni", "El Puerto de Santa María", "11"), "Cuna de las Bodegas Osborne (1772), padres del toro negro que vigila nuestras carreteras.", "w_meme_11"),
    ("Buñol", ("muni", "Buñol", "46"), "Último miércoles de agosto: una hora de tomatazos. La lavadora llora.", "w_meme_12"),
]
need = [m[1][1] for m in MEME if m[1][0] == "wd" and m[1][1]]
for m in MEME:
    if m[1][0] == "wd" and not m[1][1]:
        hits = search(m[1][2]); need.append(hits[0][0])
dm = details("meme_spots", need)
meme_items, i = [], 0
for name, ref, flavor, wid in MEME:
    if ref[0] == "muni":
        code = find(ref[1], ref[2]); lon, lat = muni_point(code)
    else:
        q = ref[1] or search(ref[2])[0][0]
        c = dm[q]["coords"][0]; lon, lat = r4(c[0]), r4(c[1])
    meme_items.append([lon, lat, name, flavor, wid])
notes.append("memeSpots: 13 lugares reales y conocidos (curado), con texto de sabor; sin cifras.")

# ---------------------------------------------------------------- write
sources = [
    {"id": "wikidata", "name": "Wikidata (SPARQL)", "publisher": "Wikimedia Foundation", "url": "https://query.wikidata.org/",
     "license": "CC0", "year": 2026, "note": "P772 código INE, P625 coordenadas, P1435 patrimonio, P757 ID UNESCO, P1083 aforo", "curated": False},
    {"id": "oapn_visitantes", "name": "Visitantes a los Parques Nacionales Españoles. Año 2025", "publisher": "OAPN / MITECO",
     "url": "https://www.miteco.gob.es/content/dam/miteco/es/parques-nacionales-oapn/red-parques-nacionales/desarrollo-socioeconomico/informes/Visitantes%20a%20los%20Parques%20Nacionales%20Espa%C3%B1oles.%20A%C3%B1o%202025.pdf",
     "license": "Reutilización datos públicos (Ley 37/2007)", "year": 2025, "note": "", "curated": False},
    {"id": "eswiki_fiti", "name": "Fiesta de Interés Turístico Internacional (lista)", "publisher": "Wikipedia en español (refs. BOE)",
     "url": "https://es.wikipedia.org/wiki/Fiesta_de_Inter%C3%A9s_Tur%C3%ADstico_Internacional", "license": "CC BY-SA 4.0", "year": 2026,
     "note": "Cada fiesta remite a su resolución en el BOE", "curated": True},
    {"id": "eswiki_vinos", "name": "Anexo:Vinos de España (DO/DOCa)", "publisher": "Wikipedia en español (fuente MAPA)",
     "url": "https://es.wikipedia.org/wiki/Anexo:Vinos_de_Espa%C3%B1a", "license": "CC BY-SA 4.0", "year": 2016,
     "note": "Localidad de referencia de cada DO curada a mano", "curated": True},
    {"id": "curated_visits", "name": "Visitantes de monumentos y museos (memorias y notas oficiales)", "publisher": "Varios (ver item)",
     "url": "https://sagradafamilia.org/en/report", "license": "Cita de datos publicados", "year": 2025,
     "note": "Cada item lleva su fuente y año; null si no hay cifra publicada verificable", "curated": True},
    {"id": "curated", "name": "Listas curadas (LaLiga 2025-26, jamón DOP/IGP, memeSpots)", "publisher": "TAIFAS (curado)",
     "url": "", "license": "", "year": 2026, "note": "Hechos bien conocidos; coordenadas de Wikidata", "curated": True},
]
fields = {
    "bic": {"label": "Bienes de Interés Cultural", "unit": "BIC", "level": "muni", "source": "wikidata", "year": 2026,
            "desc": "Nº de inmuebles BIC (o equivalente autonómico) localizados en el municipio según Wikidata; cobertura incompleta"},
}
points = {
    "unesco": {"label": "Patrimonio Mundial UNESCO", "source": "wikidata", "fields": ["name", "type", "year", "whsId", "nComponents", "wdId"], "items": unesco_items},
    "unescoParts": {"label": "Componentes de bienes UNESCO", "source": "wikidata", "fields": ["name", "whsId", "componentId"],
                    "items": [[p[0], p[1], p[2], int(p[3]), p[4]] for p in parts.values()]},
    "nationalParks": {"label": "Parques Nacionales", "source": "oapn_visitantes", "fields": ["name", "visitors", "year", "declared", "id"], "items": np_items},
    "topVisited": {"label": "Monumentos y museos más visitados", "source": "curated_visits", "fields": ["name", "visitors", "year", "kind", "sourceNote", "id"], "items": top_items},
    "laliga": {"label": "LaLiga EA Sports 2025-26", "source": "curated", "fields": ["name", "stadium", "capacity", "id"], "items": liga_items},
    "doWine": {"label": "Denominaciones de Origen de vino", "source": "eswiki_vinos", "fields": ["name", "category", "town", "muni"], "items": wine_items},
    "doJamon": {"label": "Jamón con DOP/IGP", "source": "curated", "fields": ["name", "category", "town", "muni"], "items": jamon_items},
    "fiestas": {"label": "Fiestas de Interés Turístico Internacional", "source": "eswiki_fiti", "fields": ["name", "town", "month", "declared", "muni"], "items": fiestas_items},
    "memeSpots": {"label": "Lugares meme (pero verdad)", "source": "curated", "fields": ["name", "flavor", "id"], "items": meme_items},
}
out = {"name": "culture", "sources": sources, "fields": fields, "muni": muni, "prov": {}, "ccaa": {}, "points": points, "notes": notes}
json.dump(out, open(os.path.join(OUT, "culture.json"), "w"), ensure_ascii=False, separators=(",", ":"))

md = ["# culture — maravillas, patrimonio y capas curadas", "",
      f"- `muni.*.wd_lon/wd_lat/wd_id`: {n_coord}/{len(munis_official)} municipios con coordenada Wikidata.",
      f"- `muni.*.bic`: {n_bic} municipios con ≥1 BIC (Wikidata, {len(located)} BIC localizados de {bic_total}).",
      "", "## Capas de puntos", ""]
for k, p in points.items():
    md.append(f"- **{k}** ({p['label']}): {len(p['items'])} items; campos {', '.join(p['fields'])}; fuente `{p['source']}`.")
md += ["", "## Notas / fallos", ""] + [f"- {n}" for n in notes]
open(os.path.join(OUT, "culture.md"), "w").write("\n".join(md) + "\n")
print("\n".join(md))
