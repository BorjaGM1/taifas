"""TAIFAS join: turn work/out/*.json into site/data/*.json (agent `join`). Re-runnable.

    python work/scripts/join/build_site_data.py

Inputs : work/out/{grid,munis,muni_hex_weights,geo_layers,socio,economy,culture,climate,osm}.json
         optional (round 3): work/out/censo.json (scripts/socio/censo.py), work/out/ways.json (scripts/geo/ways.py)
Outputs: site/data/{hexes,geo,cities,wonders,lenses,advisors,explorer_munis,explorer_provs,meta}.json
Cache  : work/raw/join/pt2muni.pkl (point -> municipality spatial join, keyed by input mtimes)
Ids    : work/out/ids.lock.json (published hex, wonder and city ids; the build stops if one disappears or moves)
Options: --out DIR writes the site JSON to DIR instead of site/data (tests: the id lock is checked but not updated);
         --no-url-check skips asking every meta.sources url (the check needs the network)
"""
import argparse
import datetime
import json
import math
import os
import pickle
import re
import sys
import unicodedata
from collections import Counter, defaultdict

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import vintage

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.dirname(os.path.dirname(HERE))
ROOT = os.path.dirname(WORK)
OUT = os.path.join(WORK, "out")
_ap = argparse.ArgumentParser()
_ap.add_argument("--out", help="write the site JSON here instead of site/data")
_ap.add_argument("--no-url-check", action="store_true", help="do not ask every source url")
ARGS = _ap.parse_args()
SITE = os.path.abspath(ARGS.out) if ARGS.out else os.path.join(ROOT, "site", "data")
PUBLISH = not ARGS.out  # only a build into site/data updates the id lock
CACHE = os.path.join(WORK, "raw", "join")
os.makedirs(SITE, exist_ok=True)
os.makedirs(CACHE, exist_ok=True)
sys.path.insert(0, os.path.join(WORK, "scripts", "geo"))
import geo  # noqa: E402

LOG = []


def log(*a):
    s = " ".join(str(x) for x in a)
    LOG.append(s)
    print(s)


def load(name):
    with open(os.path.join(OUT, name + ".json"), encoding="utf-8") as f:
        return json.load(f)


# ------------------------------------------------------------------ number helpers
def rnd(v, nd=2):
    if v is None:
        return None
    try:
        if isinstance(v, (bool, np.bool_)):
            return int(v)
        v = float(v)
    except (TypeError, ValueError):
        return v
    if not math.isfinite(v):
        return None
    if nd <= 0:
        return int(round(v))
    r = round(v, nd)
    return int(r) if r == int(r) and abs(r) < 1e15 else r


def sig(v, s=3):
    """round to s significant digits (keeps ints for big numbers)"""
    if v is None:
        return None
    v = float(v)
    if not math.isfinite(v):
        return None
    if v == 0:
        return 0
    d = s - int(math.floor(math.log10(abs(v)))) - 1
    return rnd(v, max(d, 0)) if d > 0 else int(round(v, d))


def fmt(v, nd=0):
    """Spanish number formatting: 1.234.567,8"""
    if v is None:
        return "—"
    v = round(float(v), nd)  # round first, so -0,04 prints "0,0" and not "-0,0"
    s = f"{abs(v):,.{nd}f}".replace(",", "X").replace(".", ",").replace("X", ".")
    if nd == 0 and abs(v) < 10000:  # RAE: no thousands separator for 4-digit numbers
        s = s.replace(".", "")
    return ("\u2212" if v < 0 else "") + s  # the minus sign, not a hyphen


def fmtk(v, nd=0):
    """fmt with the thousands dot on 4-digit numbers too, as the site's U.fmt prints them (5.893, not 5893)"""
    v = round(float(v), nd)
    s = f"{abs(v):,.{nd}f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return ("\u2212" if v < 0 else "") + s  # the minus sign, not a hyphen


def plural(n, one, many):
    """'1 bar' / '23 bares' with Spanish number formatting"""
    return f"{fmt(n)} {one if round(n) == 1 else many}"


def fmtM(v):
    if v >= 1e6:
        return fmt(v / 1e6, 1) + " M"
    if v >= 1e4:
        return fmt(v / 1e3, 0) + " mil"
    return fmt(v)


def col(arr, nd=2):
    return [rnd(x, nd) if x is not None and not (isinstance(x, float) and math.isnan(x)) else None for x in arr]


def nan2none(a, nd=2):
    a = np.asarray(a, float)
    return [None if not np.isfinite(x) else rnd(x, nd) for x in a]


def pctrank(a):
    """percentile rank in (0,1] for finite values, ties averaged; NaN stays NaN"""
    a = np.asarray(a, float)
    out = np.full(a.shape, np.nan)
    m = np.isfinite(a)
    v = a[m]
    if not len(v):
        return out
    order = v.argsort(kind="mergesort")
    ranks = np.empty(len(v))
    sv = v[order]
    i = 0
    while i < len(sv):
        j = i
        while j + 1 < len(sv) and sv[j + 1] == sv[i]:
            j += 1
        ranks[order[i:j + 1]] = (i + j) / 2.0 + 1
        i = j + 1
    out[m] = ranks / len(v)
    return out


def spearman(a, b):
    a = np.asarray(a, float)
    b = np.asarray(b, float)
    m = np.isfinite(a) & np.isfinite(b)
    if m.sum() < 10:
        return None, int(m.sum())
    ra, rb = pctrank(a[m]), pctrank(b[m])
    return float(np.corrcoef(ra, rb)[0, 1]), int(m.sum())


def comp_score(a):
    """component score in [0,1]: 0 for zero/NaN, percentile rank among positive values otherwise"""
    a = np.nan_to_num(np.asarray(a, float), nan=0.0)
    out = np.zeros(a.shape)
    m = a > 0
    if m.any():
        out[m] = pctrank(a[m])
    return out


def to_yield(score):
    """combined score -> 0..12 game yield (rank based, skewed so 10-12 are rare)"""
    s = np.nan_to_num(np.asarray(score, float))
    out = np.zeros(s.shape, int)
    m = s > 0
    if m.any():
        p = pctrank(s[m])
        out[m] = np.clip(np.round(12 * p ** 1.6), 0, 12).astype(int)
    return out


# ------------------------------------------------------------------ load inputs
grid = geo.load_grid()
G = grid["cols"]
N = grid["n"]
assert G["id"] == list(range(N))
munis_meta = load("munis")
MUN = munis_meta["munis"]
PROVN = munis_meta["provs"]
CCAAN = munis_meta["ccaas"]
W = load("muni_hex_weights")
GL = load("geo_layers")
socio = load("socio")
econ = load("economy")
# the year of each source as its own data gives it, for the texts written below (none is typed by hand)
Y_PADRON = socio["fields"]["pop"]["year"]; Y_EPA = socio["fields"]["unemp"]["year"]; Y_LIFE = socio["fields"]["lifeExp"]["year"]
Y_TERT = socio["fields"]["tertiary"]["year"]; Y_DIRCE = econ["fields"]["biz"]["year"]; Y_TOUR = econ["fields"]["hotelNights"]["year"]
cult = load("culture")
clim = load("climate")
osm = load("osm")
# round 3, optional inputs (a missing file only leaves its new keys out): the Censo anual de población (studies of the 15+,
# population 16-64; work/scripts/socio/censo.py) and the road network fitted to the grid (work/scripts/geo/ways.py)
censo = load("censo") if os.path.exists(os.path.join(OUT, "censo.json")) else {"sources": [], "fields": {}, "muni": {}, "prov": {}}
ways = load("ways") if os.path.exists(os.path.join(OUT, "ways.json")) else {"sources": []}
SM, SP, SC = socio["muni"], socio["prov"], socio["ccaa"]
OSM_YEAR = osm["sources"][0]["year"]
EM, EP, EC, ENAT = econ["muni"], econ["prov"], econ["ccaa"], econ.get("nat", {})
CM = cult["muni"]
log(f"inputs: hexes={N} munis={len(MUN)} socio.muni={len(SM)} econ.muni={len(EM)} culture.muni={len(CM)}")
extra = sorted(set(SM) - set(MUN))
if extra:
    log("socio munis not in grid (skipped):", extra)

HX = np.array(G["x"], float)
HY = np.array(G["y"], float)
HLON = np.array(G["lon"], float)
HLAT = np.array(G["lat"], float)
HPROV = G["prov"]
HCCAA = G["ccaa"]
QR = {(q, r): i for i, (q, r) in enumerate(zip(G["q"], G["r"]))}
DIRS = ((1, 0), (1, -1), (0, -1), (-1, 0), (-1, 1), (0, 1))
NEI = [[QR[(G["q"][i] + a, G["r"][i] + b)] for a, b in DIRS if (G["q"][i] + a, G["r"][i] + b) in QR] for i in range(N)]


def ring(i, k):
    """hex ids at exact distance k from hex i (only land hexes)"""
    q0, r0 = G["q"][i], G["r"][i]
    out = []
    for dq in range(-k, k + 1):
        for dr in range(max(-k, -dq - k), min(k, -dq + k) + 1):
            if max(abs(dq), abs(dr), abs(dq + dr)) == k:
                j = QR.get((q0 + dq, r0 + dr))
                if j is not None:
                    out.append(j)
    return out


# municipality -> main hex
MAINHEX = {c: max(ws, key=lambda t: t[1])[0] for c, ws in W.items()}


def mpop(c):
    return (SM.get(c) or {}).get("pop")


# ------------------------------------------------------------------ points -> hex & muni
def pts_xy(items):
    a = np.array([[it[0], it[1]] for it in items], float) if items else np.zeros((0, 2))
    return a


def to_hex(items, snap_km=0):
    a = pts_xy(items)
    if not len(a):
        return np.zeros(0, int)
    x, y = geo.project(a[:, 0], a[:, 1])
    q, r = geo.xy_to_qr(x, y)
    out = np.full(len(a), -1, int)
    for k in range(len(a)):
        h = geo._index.get((int(q[k]), int(r[k])))
        if h is None:
            h = geo._alias.get((int(q[k]), int(r[k])))
        if h is None and snap_km:
            h = geo.xy_to_hex(x[k], y[k], snap_km)
        out[k] = -1 if h is None else h
    return out


OSMP = {k: v["items"] for k, v in osm["points"].items()}
# castles: drop OSM castle_type palace/manor/stately/mansion (city palaces, e.g. 60 "palaus" in Barcelona)
NOT_CASTLE = {"palace", "manor", "stately", "mansion", "maison"}
_nc = len(OSMP["castles"])
OSMP["castles"] = [it for it in OSMP["castles"] if (it[3] if len(it) > 3 else None) not in NOT_CASTLE]
log(f"castles: kept {len(OSMP['castles'])}/{_nc} (dropped castle_type palace/manor/stately/mansion)")
CP ={k: v["items"] for k, v in cult["points"].items()}
CLP = {k: v["items"] for k, v in clim["points"].items()}
COASTAL = {"ports", "marinas", "beaches", "lighthouses", "airports"}
LAYERS = {}  # name -> items
for k, v in OSMP.items():
    LAYERS["osm:" + k] = v
for k, v in CP.items():
    LAYERS["cult:" + k] = v
for k in ("quakes", "fires"):
    LAYERS["clim:" + k] = CLP[k]
PHEX = {}
for k, items in LAYERS.items():
    base = k.split(":")[1]
    PHEX[k] = to_hex(items, snap_km=8 if (base in COASTAL or k.startswith("cult:")) else 0)
log("points->hex:", ", ".join(f"{k.split(':')[1]} {int((h >= 0).sum())}/{len(h)}" for k, h in PHEX.items()))

# point -> municipality (spatial join against es-atlas polygons; cached)
MUNI_LAYERS = [k for k in LAYERS if k.split(":")[1] not in ("cafes", "restaurants", "quakes", "unescoParts", "sunGrid")]
src_files = [os.path.join(OUT, f) for f in ("osm.json", "culture.json", "climate.json", "munis.json")]
key = [round(os.path.getmtime(f)) for f in src_files] + sorted(MUNI_LAYERS) + [len(LAYERS[k]) for k in sorted(MUNI_LAYERS)]
cache_f = os.path.join(CACHE, "pt2muni.pkl")
PMUNI = None
if os.path.exists(cache_f):
    with open(cache_f, "rb") as f:
        ck = pickle.load(f)
    if ck.get("key") == key:
        PMUNI = ck["data"]
if PMUNI is None:
    import shapely
    from shapely.strtree import STRtree
    from common import topo_decode  # geo agent helper (reads raw/geo/es_municipalities.json as data)
    ms = topo_decode(os.path.join(WORK, "raw", "geo", "es_municipalities.json"), "municipalities")
    ms = [(c.zfill(5), g) for c, _, g in ms if c.zfill(5) in MUN and g is not None]
    codes = np.array([c for c, _ in ms])
    geoms = [g for _, g in ms]
    tree = STRtree(geoms)
    PMUNI = {}
    for k in MUNI_LAYERS:
        a = pts_xy(LAYERS[k])
        res = np.array([None] * len(a), dtype=object)
        if len(a):
            pts = shapely.points(a)
            ii, jj = tree.query(pts, predicate="within")
            res[ii] = codes[jj]
            miss = np.where(res == None)[0]  # noqa: E711
            if len(miss):
                ii2, jj2 = tree.query_nearest(pts[miss], max_distance=0.03)
                res[miss[ii2]] = codes[jj2]
        PMUNI[k] = res
        log(f"  {k}: {sum(r is not None for r in res)}/{len(res)} in a municipality")
    with open(cache_f, "wb") as f:
        pickle.dump({"key": key, "data": PMUNI}, f)


def hex_count(k, weights=None):
    h = PHEX[k]
    m = h >= 0
    w = None if weights is None else np.nan_to_num(np.asarray(weights, float))[m]
    return np.bincount(h[m], weights=w, minlength=N).astype(float)


def muni_count(k, weights=None):
    out = Counter()
    for i, c in enumerate(PMUNI[k]):
        if c is not None:
            out[c] += 1 if weights is None else (weights[i] or 0)
    return out


# ------------------------------------------------------------------ municipality table
CODES = sorted(MUN)

# Wikidata, one SPARQL query for every municipality (INE code P772): official area P2046 and elevation P2044
# (psn: = values normalised to SI units, so km² vs ha vs m² does not matter). Cached; deprecated ranks ignored.
WD_F = os.path.join(CACHE, "wikidata_muni_area_elev.json")
WD_Q = """SELECT ?m ?ine ?area ?arank ?elev ?erank WHERE {
  ?m wdt:P772 ?ine . FILTER(STRLEN(?ine) = 5)
  OPTIONAL { ?m p:P2046 ?as . ?as psn:P2046/wikibase:quantityAmount ?area . ?as wikibase:rank ?arank . }
  OPTIONAL { ?m p:P2044 ?es . ?es psn:P2044/wikibase:quantityAmount ?elev . ?es wikibase:rank ?erank . }
}"""


def wd_fetch():
    import time
    import requests
    for k in range(6):
        try:
            r = requests.get("https://query.wikidata.org/sparql", params={"query": WD_Q, "format": "json"}, timeout=180,
                             headers={"User-Agent": "taifas-hexmap/0.1 (educational project)", "Accept": "application/sparql-results+json"})
        except requests.RequestException as e:
            log("wikidata fetch error:", e)
            time.sleep(15 * 2 ** k)
            continue
        if r.status_code == 429 or r.status_code >= 500:
            try:
                wait = float(r.headers.get("Retry-After") or 0)
            except ValueError:
                wait = 0
            time.sleep(max(wait, 15 * 2 ** k))
            continue
        r.raise_for_status()
        short = lambda b, key: b[key]["value"].rsplit("/", 1)[-1].split("#")[-1] if key in b else None  # noqa: E731
        num = lambda b, key: float(b[key]["value"]) if key in b else None  # noqa: E731
        rows = [[short(b, "m"), b["ine"]["value"], num(b, "area"), short(b, "arank"), num(b, "elev"), short(b, "erank")]
                for b in r.json()["results"]["bindings"]]
        with open(WD_F, "w", encoding="utf-8") as f:
            json.dump({"query": WD_Q, "fetched": datetime.date.today().isoformat(), "rows": rows}, f)
        return rows
    log("wikidata fetch FAILED: falling back to es-atlas areas and hex elevations")
    return []


if not os.path.exists(WD_F):
    wd_fetch()
WD_ROWS, WD_FETCHED = [], datetime.date.today().isoformat()
if os.path.exists(WD_F):
    with open(WD_F, encoding="utf-8") as f:
        _wd = json.load(f)
    WD_ROWS, WD_FETCHED = _wd["rows"], _wd.get("fetched") or WD_FETCHED
WD_AREA, WD_ELEV = defaultdict(lambda: defaultdict(set)), defaultdict(lambda: defaultdict(set))
for _q, ine, a, ar, e, er in WD_ROWS:
    if len(ine) != 5:
        continue
    if a is not None and a > 0:
        WD_AREA[ine][ar].add(a / 1e6)
    if e is not None:
        WD_ELEV[ine][er].add(e)


def wd_best(d):
    """values of the best rank present (preferred > normal; deprecated never used)"""
    return sorted(d.get("PreferredRank") or d.get("NormalRank") or [])


MT = {c: {} for c in CODES}  # merged numeric table per municipality
_area_n = Counter()
for c in CODES:
    MT[c].update({k: v for k, v in (SM.get(c) or {}).items() if isinstance(v, (int, float))})
    MT[c].update({k: v for k, v in (EM.get(c) or {}).items() if isinstance(v, (int, float))})
    if (CM.get(c) or {}).get("bic") is not None:
        MT[c]["bic"] = CM[c]["bic"]
    a = MUN[c].get("area_km2")  # es-atlas: quantised to ~190 m, so small municipalities come out too small
    cand = wd_best(WD_AREA.get(c, {}))
    if cand and a:
        w = min(cand, key=lambda x: abs(math.log(x / a)))
        # sanity check: Wikidata has unit slips (x10, x100) and stale values; the es-atlas boundary error is about
        # proportional to the perimeter, so tolerate max(15 %, 2·sqrt(area) + 1 km²) and fall back otherwise
        if abs(w - a) <= max(0.15 * a, 2 * math.sqrt(a) + 1):
            a = w
            _area_n["wikidata"] += 1
        else:
            _area_n["es-atlas (Wikidata rejected)"] += 1
    elif cand:
        a = cand[0]
        _area_n["wikidata"] += 1
    else:
        _area_n["es-atlas (no Wikidata)"] += 1
    if a:
        MT[c]["area"] = a
log("municipal areas:", dict(_area_n))
# Padrón 2021 from the cached INE table 29005 (same file socio/build.py reads): post-pandemic change 2021 -> 2025
POP21 = {}
_t29005 = os.path.join(WORK, "raw", "socio", "t29005.csv")
if os.path.exists(_t29005):
    with open(_t29005, encoding="utf-8-sig") as f:
        next(f)
        for line in f:
            r = line.rstrip("\n").split(";")
            if len(r) >= 4 and r[1] == "Total" and r[2] == "2021" and r[3].strip().strip('"') not in ("", "..", ".", "-"):
                POP21[r[0][:5]] = int(r[3].strip().strip('"').replace(".", ""))
for c in CODES:
    if POP21.get(c) and MT[c].get("pop"):
        MT[c]["pop2021"] = POP21[c]
        MT[c]["popChange21"] = (MT[c]["pop"] / POP21[c] - 1) * 100
log(f"padrón 2021: {len(POP21)} municipios en t29005; popChange21 en {sum(1 for c in CODES if 'popChange21' in MT[c])}/{len(CODES)}")
# Censo anual (round 3): higher education of the 15+ and population 16-64; registered unemployment (SEPE) per 100 people
# aged 16-64, only where the SEPE publishes the figure (not in municipalities with fewer than 5 unemployed)
for c in CODES:
    MT[c].update({k: v for k, v in (censo["muni"].get(c) or {}).items() if isinstance(v, (int, float))})
    if MT[c].get("unempReg") is not None and MT[c].get("pop1664"):
        MT[c]["unempRegPct"] = MT[c]["unempReg"] / MT[c]["pop1664"] * 100
log(f"censo: eduHigher en {sum(1 for c in CODES if 'eduHigher' in MT[c])}/{len(CODES)} municipios; "
    f"unempRegPct en {sum(1 for c in CODES if 'unempRegPct' in MT[c])}/{len(CODES)}")
OSM_COUNT_LAYERS = ["bars", "churches", "cathedrals", "monasteries", "castles", "museums", "universities",
                    "roundabouts", "mercadona", "lidl", "windTurbines", "military", "beaches", "mines",
                    "solarFarms", "powerplants", "bullrings", "lighthouses", "marinas", "ports", "airports", "stadiums"]
for L in OSM_COUNT_LAYERS:
    for c, n in muni_count("osm:" + L).items():
        MT[c][L] = n
mwv = [it[4] if len(it) > 4 else None for it in OSMP["powerplants"]]
for c, v in muni_count("osm:powerplants", mwv).items():
    MT[c]["mw"] = v
for c, v in muni_count("clim:fires", [it[3] for it in CLP["fires"]]).items():
    MT[c]["fireHa"] = v
for c, n in muni_count("cult:fiestas").items():
    MT[c]["fiestas"] = n
for c in CODES:
    t = MT[c]
    pop = t.get("pop")
    for L in ("bars", "churches", "castles", "museums", "universities", "roundabouts", "windTurbines", "beaches",
              "mercadona", "bic"):
        t.setdefault(L, 0)
    if pop:
        if t.get("area"):
            t["dens"] = pop / t["area"]
        t["barsPer10k"] = t["bars"] / pop * 1e4
        t["churchesPer10k"] = t["churches"] / pop * 1e4
        if t.get("biz") is not None:
            t["bizPer1k"] = t["biz"] / pop * 1e3
        hn = (t.get("hotelNights") or 0) + (t.get("aptNights") or 0)
        if t.get("hotelNights") is not None or t.get("aptNights") is not None:
            t["touristNightsPc"] = hn / pop
    if t.get("churches"):
        t["barChurch"] = t["bars"] / t["churches"]
    if t.get("area"):
        t["roundaboutsPer100km2"] = t["roundabouts"] / t["area"] * 100

# province population (sum of municipalities)
PROVPOP = defaultdict(float)
for c in CODES:
    if mpop(c):
        PROVPOP[MUN[c]["prov"]] += mpop(c)
SPAIN_POP = sum(PROVPOP.values())
log(f"Spain population (sum munis in grid) = {SPAIN_POP:,.0f}; Madrid = {mpop('28079'):,}")

# ------------------------------------------------------------------ municipality -> hex aggregation
popH = np.zeros(N)
pop01H = np.zeros(N)   # pop2001 of munis with both
pop25bH = np.zeros(N)  # pop2025 of munis with both
areaH = np.zeros(N)
pop21H = np.zeros(N)   # pop2021 of munis with both
pop25cH = np.zeros(N)  # pop2025 of munis with both
RATE_FIELDS = ["incomePerson", "age65", "foreign", "under18", "ageMean", "gini", "hhSingle"]
num = {f: np.zeros(N) for f in RATE_FIELDS}
den = {f: np.zeros(N) for f in RATE_FIELDS}
COUNT_FIELDS = ["bic", "biz", "hotelNights", "aptNights", "unempReg"]
cntH = {f: np.zeros(N) for f in COUNT_FIELDS}
for c in CODES:
    t = MT[c]
    pop = t.get("pop") or 0
    for h, w in W[c]:
        popH[h] += w * pop
        if t.get("area"):
            areaH[h] += w * t["area"]
        if t.get("pop2001") and pop:
            pop01H[h] += w * t["pop2001"]
            pop25bH[h] += w * pop
        if t.get("pop2021") and pop:
            pop21H[h] += w * t["pop2021"]
            pop25cH[h] += w * pop
        for f in RATE_FIELDS:
            v = t.get(f)
            # share of single-person households is weighted by households (pop / mean household size), the rest by people
            wt = pop / t["hhSize"] if f == "hhSingle" and t.get("hhSize") else pop
            if v is not None and pop:
                num[f][h] += w * wt * v
                den[f][h] += w * wt
        for f in COUNT_FIELDS:
            if t.get(f) is not None:
                cntH[f][h] += w * t[f]
HEX_KM2 = 1.5 * math.sqrt(3) * geo.R ** 2 / 1e6
areaH = np.where(areaH > 0.5, areaH, HEX_KM2 * np.maximum(np.array(G["landFrac"], float), 0.05))
with np.errstate(invalid="ignore", divide="ignore"):
    rateH = {f: np.where(den[f] > 0, num[f] / np.where(den[f] > 0, den[f], 1), np.nan) for f in RATE_FIELDS}
    densH = popH / areaH
    popChangeH = np.where(pop01H > 0, (pop25bH / np.where(pop01H > 0, pop01H, 1) - 1) * 100, np.nan)
    popChange21H = np.where(pop21H > 0, (pop25cH / np.where(pop21H > 0, pop21H, 1) - 1) * 100, np.nan)
log(f"hex pop sum = {popH.sum():,.0f}")
# round 3: share of the 15+ with higher education and registered unemployment per 100 people aged 16-64, as ratios of the
# municipal counts spread by area; only the municipalities with a published figure count, above and below the line
eduNH, eduDH, uregNH, uregDH = (np.zeros(N) for _ in range(4))
for c in CODES:
    t = MT[c]
    for h, w in W[c]:
        if t.get("eduHigherN") is not None and t.get("pop15"):
            eduNH[h] += w * t["eduHigherN"]
            eduDH[h] += w * t["pop15"]
        if t.get("unempRegPct") is not None:
            uregNH[h] += w * t["unempReg"]
            uregDH[h] += w * t["pop1664"]
with np.errstate(invalid="ignore", divide="ignore"):
    eduHigherH = np.where(eduDH > 0, eduNH / np.where(eduDH > 0, eduDH, 1) * 100, np.nan)
    unempRegPctH = np.where(uregDH > 0, uregNH / np.where(uregDH > 0, uregDH, 1) * 100, np.nan)


def provval(field, src=SP, fallback=None):
    out = np.full(N, np.nan)
    for i in range(N):
        d = src.get(HPROV[i]) or {}
        v = d.get(field)
        if v is None and fallback:
            v = (fallback.get(HPROV[i]) or {}).get(field)
        if v is not None:
            out[i] = v
    return out


unempH = provval("unemp")
lifeExpH = provval("lifeExp")
tertiaryH = provval("tertiary")
gdpPcH = provval("gdpPc", EP)
motherAgeH = provval("motherAge")
# foreign overnight stays per inhabitant (province, hotels + tourist apartments)
GUIRI_P = {}
for p, d in EP.items():
    fn = (d.get("hotelNights") or 0) * (d.get("hotelForeignSh") or 0) + (d.get("aptNights") or 0) * (d.get("aptForeignSh") or 0)
    if PROVPOP.get(p):
        GUIRI_P[p] = fn / PROVPOP[p]
guiriH = np.array([GUIRI_P.get(p, np.nan) for p in HPROV])

# ------------------------------------------------------------------ point counts per hex
cnt = {L: hex_count("osm:" + L) for L in OSM_COUNT_LAYERS}
mwH = hex_count("osm:powerplants", [x if x is not None else 0 for x in mwv])
solarMwH = hex_count("osm:solarFarms", [it[3] if len(it) > 3 and it[3] is not None else 0 for it in OSMP["solarFarms"]])
quakesH = hex_count("clim:quakes")
fireHaH = hex_count("clim:fires", [it[3] for it in CLP["fires"]])
uniPartsH = hex_count("cult:unescoParts")
unescoH = hex_count("cult:unesco")
fiestasH = hex_count("cult:fiestas")
log(f"quakes on land hexes: {int(quakesH.sum())}; fire ha on hexes: {fireHaH.sum():,.0f}")


def pooled_rate(count, pop, per=1e4, minpop=300):
    out = np.full(N, np.nan)
    for i in range(N):
        if pop[i] >= minpop:
            out[i] = count[i] / pop[i] * per
        else:
            idx = [i] + NEI[i]
            pp = pop[idx].sum()
            if pp >= minpop:
                out[i] = count[idx].sum() / pp * per
    return out


barsPer10kH = pooled_rate(cnt["bars"], popH)
churchesPer10kH = pooled_rate(cnt["churches"], popH)
barChurchH = np.full(N, np.nan)
for i in range(N):
    b, c = cnt["bars"][i], cnt["churches"][i]
    if b + c < 3 or c == 0:
        idx = [i] + NEI[i]
        b, c = cnt["bars"][idx].sum(), cnt["churches"][idx].sum()
    if b + c >= 3 and c > 0:
        barChurchH[i] = b / c
roundH = cnt["roundabouts"] / areaH * 100


# nearest Mercadona (projected post-inset metres, brute force)
def nearest_km(px, py, layer):
    a = pts_xy(OSMP[layer])
    mx, my = geo.project(a[:, 0], a[:, 1])
    out = np.empty(len(px))
    for s in range(0, len(px), 500):
        dx = px[s:s + 500, None] - mx[None, :]
        dy = py[s:s + 500, None] - my[None, :]
        out[s:s + 500] = np.sqrt((dx * dx + dy * dy).min(1)) / 1000
    return out


mercKmH = nearest_km(HX, HY, "mercadona")
lidlKmH = nearest_km(HX, HY, "lidl")

# ------------------------------------------------------------------ climate lattice -> hexes (IDW in lon/lat, pre-inset)
CG = CLP["climateGrid"]
cg_f = clim["points"]["climateGrid"]["fields"]
cga = np.array([[it[0], it[1]] for it in CG], float)


def idw(field, k=4, lon=HLON, lat=HLAT):
    j = cg_f.index(field) + 2  # items are [lon, lat, name, ...]
    vals = np.array([np.nan if it[j] is None else it[j] for it in CG], float)
    m = np.isfinite(vals)
    if m.sum() < 10:
        return None
    plon, plat, pv = cga[m, 0], cga[m, 1], vals[m]
    out = np.empty(len(lon))
    for s in range(0, len(lon), 500):
        la = lat[s:s + 500, None]
        dx = (lon[s:s + 500, None] - plon[None, :]) * np.cos(np.radians(la))
        dy = la - plat[None, :]
        d = np.sqrt(dx * dx + dy * dy)
        nn = np.argsort(d, 1)[:, :k]
        dn = np.take_along_axis(d, nn, 1)
        w = 1.0 / (dn + 0.01) ** 2
        out[s:s + 500] = (w * pv[nn]).sum(1) / w.sum(1)
    return out


CLIM = {}
for f in ("tmaxJul", "tminJan", "precipYear", "hotDays", "frostDays"):
    CLIM[f] = idw(f)
# sunshine: Open-Meteo pattern calibrated with AEMET station normals (work/scripts/climate/calibrate_sun.py)
SUN = json.load(open(os.path.join(OUT, "sun.json"))) if os.path.exists(os.path.join(OUT, "sun.json")) else None
if SUN:
    _sp = np.array(SUN["points"], float)
    _sx, _sy, _sv = _sp[:, 0], _sp[:, 1], _sp[:, 2]
    CLIM["sunHours"] = np.empty(len(HLON))
    for s in range(0, len(HLON), 500):
        la = HLAT[s:s + 500, None]
        dx = (HLON[s:s + 500, None] - _sx[None, :]) * np.cos(np.radians(la))
        dy = la - _sy[None, :]
        d = np.sqrt(dx * dx + dy * dy)
        nn = np.argsort(d, 1)[:, :4]
        w = 1.0 / (np.take_along_axis(d, nn, 1) + 0.01) ** 2
        CLIM["sunHours"][s:s + 500] = (w * _sv[nn]).sum(1) / w.sum(1)
    log(f"climate IDW done; sun hours from {SUN['method']} ({len(_sp)} points, LOO MAE {SUN['loo_mae_h']})")
else:
    log("climate IDW done; no out/sun.json -> sun-hours lens DROPPED, joy uses dryness")
# a gridded pattern (Open-Meteo ERA5 or NASA POWER) calibrated with AEMET, else AEMET stations interpolated on their own
SUN_PAT = bool(SUN) and SUN.get("best") in ("om_x_ratiofield", "pattern_linear")
SUN_OM = SUN_PAT and SUN.get("pattern", "om") == "om"
SUN_PW = SUN_PAT and SUN.get("pattern") == "power"
SUN_PSRC = "ERA5 (Open-Meteo 2023)" if SUN_OM else "satélite NASA POWER (CERES, celdas de 1°)" if SUN_PW else ""
SUN_HOW = (f"{SUN_PSRC} calibrado con normales AEMET 1991-2020" if SUN_PAT
           else f"normales AEMET 1991-2020 de {SUN['stations']} estaciones, interpoladas" if SUN else "")

# per-municipality climate & elevation from its main hex
for c in CODES:
    h = MAINHEX[c]
    for f in CLIM:
        MT[c][f] = float(CLIM[f][h])
    MT[c]["elev"] = G["elev"][h]
    MT[c]["hex"] = h
mx_, my_ = np.array([MUN[c]["x"] for c in CODES], float), np.array([MUN[c]["y"] for c in CODES], float)
mk = nearest_km(mx_, my_, "mercadona")
for c, v in zip(CODES, mk):
    MT[c]["mercadonaKm"] = 0.0 if MT[c].get("mercadona") else float(v)

# ------------------------------------------------------------------ yields
COVER = grid["enums"]["cover"]
cover = np.array(G["cover"])
coverShare = np.array([s if s is not None else 0 for s in G["coverShare"]], float)
clc = np.array([c if c is not None else 0 for c in G["clc"]])
coast = np.array(G["coast"])
FARM = {COVER.index(k) for k in ("cultivo", "olivar y viñedo", "dehesa", "pradera")}
farm = np.array([coverShare[i] if cover[i] in FARM else 0.0 for i in range(N)])
precip = np.nan_to_num(CLIM["precipYear"], nan=0)
fishing = coast * (1 + cnt["ports"] + cnt["marinas"])
food = 0.5 * comp_score(farm) + 0.25 * comp_score(precip) + 0.25 * comp_score(fishing)

provShare = np.array([popH[i] / PROVPOP[HPROV[i]] if PROVPOP.get(HPROV[i]) else 0 for i in range(N)])
indGva = np.array([(EP.get(HPROV[i]) or {}).get("gva", 0) * (EP.get(HPROV[i]) or {}).get("gvaSh_ind", 0) for i in range(N)]) * provShare
prod = 0.5 * comp_score(indGva) + 0.2 * comp_score(mwH) + 0.15 * comp_score(cnt["mines"]) + 0.15 * comp_score(cnt["windTurbines"])

gdpH = np.array([(EP.get(HPROV[i]) or {}).get("gdp", 0) for i in range(N)]) * provShare  # M€
gold = comp_score(gdpH)
rdH = np.array([(EC.get(HCCAA[i]) or {}).get("rd_pct_gdp", 0) for i in range(N)]) / 100 * gdpH
sci = 0.6 * comp_score(cnt["universities"]) + 0.4 * comp_score(rdH)
cult_s = 0.3 * comp_score(uniPartsH + 3 * unescoH) + 0.3 * comp_score(cntH["bic"]) + 0.2 * comp_score(cnt["museums"]) + 0.2 * comp_score(cnt["castles"])
faith_s = comp_score(cnt["churches"] + 5 * cnt["cathedrals"] + 2 * cnt["monasteries"])

# tourist nights per hex: municipal tourist points + province remainder spread by population
nightsH = cntH["hotelNights"] + cntH["aptNights"]
pt_nights_prov = defaultdict(float)
non_pt_pop = defaultdict(float)
for c in CODES:
    t = MT[c]
    if t.get("hotelNights") is not None or t.get("aptNights") is not None:
        pt_nights_prov[MUN[c]["prov"]] += (t.get("hotelNights") or 0) + (t.get("aptNights") or 0)
    elif t.get("pop"):
        non_pt_pop[MUN[c]["prov"]] += t["pop"]
rem = {p: max(0.0, (d.get("hotelNights") or 0) + (d.get("aptNights") or 0) - pt_nights_prov[p]) for p, d in EP.items()}
for c in CODES:
    t = MT[c]
    if t.get("hotelNights") is None and t.get("aptNights") is None and t.get("pop") and non_pt_pop[MUN[c]["prov"]]:
        share = rem.get(MUN[c]["prov"], 0) * t["pop"] / non_pt_pop[MUN[c]["prov"]]
        for h, w in W[c]:
            nightsH[h] += w * share
tour = 0.6 * comp_score(nightsH) + 0.4 * comp_score(cnt["beaches"])
sunny = CLIM["sunHours"] if SUN else np.where(precip > 0, 1.0 / np.maximum(precip, 1), 0)
joy = 0.5 * comp_score(np.nan_to_num(barsPer10kH) * (cnt["bars"] > 0)) + 0.2 * comp_score(cnt["bars"]) + 0.1 * comp_score(fiestasH) + 0.2 * comp_score(sunny)
Y = {"food": to_yield(food), "prod": to_yield(prod), "gold": to_yield(gold), "sci": to_yield(sci),
     "cult": to_yield(cult_s), "faith": to_yield(faith_s), "tour": to_yield(tour), "joy": to_yield(joy)}
for k, v in Y.items():
    log(f"yield {k}: mean {v.mean():.2f}, 0s {int((v == 0).sum())}, 12s {int((v == 12).sum())}")
_yall = np.concatenate(list(Y.values()))
_ysh = lambda lo, hi: fmt(((_yall >= lo) & (_yall <= hi)).mean() * 100)  # noqa: E731
HOW_YIELDS = {
    "escala": "Cada rendimiento es un entero 0-12. Se combinan componentes en percentiles (0 si el hexágono no tiene nada) y la mezcla se pasa a percentil p; "
              f"rendimiento = round(12·p^1,6). Sumando los ocho rendimientos de todos los hexágonos, el {_ysh(0, 0)} % vale 0, el {_ysh(1, 5)} % "
              f"queda entre 1 y 5, el {_ysh(6, 9)} % entre 6 y 9 y el {_ysh(10, 12)} % llega a 10-12.",
    "food": "Comida = 50 % cuota del uso agrario dominante (cultivo, olivar/viñedo, dehesa, pradera; CORINE 2018) + 25 % precipitación anual (E-OBS/ERA5) + 25 % pesca (hexágono costero + puertos y puertos deportivos OSM).",
    "prod": "Producción = 50 % VAB industrial provincial (Eurostat 2023) repartido por población + 20 % MW de centrales eléctricas (OSM) + 15 % minas y canteras (OSM) + 15 % aerogeneradores (OSM).",
    "gold": "Oro = PIB provincial 2024 (INE Contabilidad Regional) repartido entre hexágonos según su población.",
    "sci": "Ciencia = 60 % universidades/centros universitarios (OSM) + 40 % gasto en I+D estimado (% PIB de la CCAA × PIB del hexágono; Eurostat/INE 2024).",
    "cult": "Cultura = 30 % Patrimonio Mundial UNESCO (bienes y componentes, Wikidata) + 30 % BIC (Wikidata, repartidos por área municipal) + 20 % museos + 20 % castillos (OSM).",
    "faith": "Fe = iglesias y ermitas + 5 × catedrales + 2 × monasterios (OSM).",
    "tour": f"Turismo = 60 % pernoctaciones hoteleras y en apartamentos turísticos {Y_TOUR} (INE EOH/EOAP: puntos turísticos + resto provincial repartido por población) + 40 % playas (OSM).",
    "joy": "Alegría = 50 % bares por 10.000 hab + 20 % número de bares (OSM) + 10 % Fiestas de Interés Turístico Internacional + 20 % " + (f"horas de sol al año ({SUN_HOW})." if SUN else "'sol' (aproximado como poca lluvia: no hay horas de sol nacionales fiables)."),
}

# the same recipes as data (meta.howYieldsParts): weight (they add up to 1), label, source text and the meta.sources ids
_CLIM_IDS = ["eobs", "openmeteo_era5", "nasa_power"]
_SUN_IDS = (["aemet_normals"] + (["openmeteo_sun"] if SUN_OM else ["nasa_power_kt"] if SUN_PW else [])) if SUN else []
_part = lambda w, label, source, ids: {"weight": w, "label": label, "source": source, "sourceIds": ids}  # noqa: E731
_OSM = f"OpenStreetMap ({OSM_YEAR})"
HOW_YIELDS_PARTS = {
    "food": [_part(0.5, "Cuota del uso agrario dominante (cultivo, olivar y viñedo, dehesa o pradera)", "CORINE Land Cover 2018", ["clc2018"]),
             _part(0.25, "Precipitación anual", "E-OBS / ERA5 (2015-2024)", _CLIM_IDS),
             _part(0.25, "Pesca: hexágono costero, más sus puertos y puertos deportivos", _OSM, ["osm"])],
    "prod": [_part(0.5, "VAB industrial de la provincia, repartido entre hexágonos por población", "Eurostat (2023)", ["eurostat_gva", "ine_padron"]),
             _part(0.2, "Megavatios de las centrales eléctricas", _OSM, ["osm"]),
             _part(0.15, "Minas y canteras", _OSM, ["osm"]),
             _part(0.15, "Aerogeneradores", _OSM, ["osm"])],
    "gold": [_part(1.0, "PIB de la provincia, repartido entre hexágonos por población", "INE, Contabilidad Regional (2024)", ["ine_cre", "ine_padron"])],
    "sci": [_part(0.6, "Universidades, facultades y campus", _OSM, ["osm"]),
            _part(0.4, "Gasto en I+D estimado (% del PIB de la comunidad × PIB del hexágono)", "Eurostat / INE (2024)", ["eurostat_rd", "ine_cre"])],
    "cult": [_part(0.3, "Patrimonio Mundial UNESCO (bienes y componentes)", "Wikidata", ["wikidata"]),
             _part(0.3, "Bienes de Interés Cultural, repartidos por superficie municipal", "Wikidata", ["wikidata"]),
             _part(0.2, "Museos", _OSM, ["osm"]),
             _part(0.2, "Castillos", _OSM, ["osm"])],
    "faith": [_part(1.0, "Templos: iglesias y ermitas + 5 × catedrales + 2 × monasterios", _OSM, ["osm"])],
    "tour": [_part(0.6, "Pernoctaciones en hoteles y apartamentos turísticos (puntos turísticos; el resto de la provincia, por población)", f"INE, EOH y EOAP ({Y_TOUR})", ["ine_eoh", "ine_eoap", "ine_padron"]),
             _part(0.4, "Playas con nombre", _OSM, ["osm"])],
    "joy": [_part(0.5, "Bares por cada 10.000 habitantes", _OSM + " · INE, Padrón", ["osm", "ine_padron"]),
            _part(0.2, "Número de bares", _OSM, ["osm"]),
            _part(0.1, "Fiestas de Interés Turístico Internacional", "Wikipedia (referencias del BOE)", ["eswiki_fiti"]),
            _part(0.2, "Horas de sol al año" if SUN else "Poca lluvia (en lugar de horas de sol)", SUN_HOW if SUN else "E-OBS / ERA5 (2015-2024)", _SUN_IDS or _CLIM_IDS)],
}
for _k, _parts in HOW_YIELDS_PARTS.items():
    assert abs(sum(pt["weight"] for pt in _parts) - 1) < 1e-9, _k

# ------------------------------------------------------------------ resources
RES = ["vino", "aceite", "jamón", "pesca", "naranjas", "eólica", "solar", "nuclear", "mina", "puerto", "aeropuerto", "castillo"]
RI = {k: i for i, k in enumerate(RES)}
res = [None] * N
RES_RULES = {
    "nuclear": "Central nuclear en servicio (OSM, con potencia registrada)",
    "aeropuerto": "Aeropuerto con código IATA (OSM)",
    "puerto": "Puerto comercial/ferry (OSM)",
    "vino": "Localidad de referencia de una DO/DOCa, o viñedo dominante (CORINE 221) a < 40 km de una",
    "jamón": "Localidad DOP/IGP de jamón, o dehesa dominante (CORINE 244, ≥ 40 %)",
    "mina": "≥ 1 pozo minero o ≥ 5 canteras (OSM). El umbral subió de 3 a 5 canteras porque la mina se comía el mapa",
    "eólica": "≥ 10 aerogeneradores (OSM)",
    "solar": "≥ 20 MW o ≥ 3 plantas solares (OSM)",
    "naranjas": "Frutales dominantes (CORINE 222, que no separa cítricos de otros frutales) en la Comunitat Valenciana o Murcia: tierra de naranjos, aunque no todos lo sean",
    "aceite": "Olivar dominante (CORINE 223)",
    "pesca": "Hexágono costero con puerto pesquero o puerto deportivo/pesquero (OSM)",
    "castillo": "≥ 3 castillos (OSM)",
}
nuke = np.zeros(N, bool)
for it, h in zip(OSMP["powerplants"], PHEX["osm:powerplants"]):
    if h >= 0 and it[3] == "nuclear" and it[4]:
        nuke[h] = True
airp = np.zeros(N, bool)
for it, h in zip(OSMP["airports"], PHEX["osm:airports"]):
    if h >= 0 and it[3]:
        airp[h] = True
portc = np.zeros(N, bool)
fishp = np.zeros(N, bool)
for it, h in zip(OSMP["ports"], PHEX["osm:ports"]):
    if h >= 0:
        if it[3] in ("fishing",):
            fishp[h] = True
        elif it[3] not in ("marina", "shipyard"):
            portc[h] = True
do_hex = [h for h in PHEX["cult:doWine"] if h >= 0]
jam_hex = set(h for h in PHEX["cult:doJamon"] if h >= 0)
do_xy = np.array([[HX[h], HY[h]] for h in do_hex]) if do_hex else np.zeros((0, 2))
pozos = np.zeros(N)
for it, h in zip(OSMP["mines"], PHEX["osm:mines"]):
    if h >= 0 and it[3] == "pozo minero":
        pozos[h] += 1
canteras = cnt["mines"] - pozos
QUARRY_MIN = 5  # with 3 quarries "mina" took 648 hexes, more than any other resource
VALMUR = {"03", "12", "46", "30"}
for i in range(N):
    near_do = len(do_xy) and np.min(np.hypot(do_xy[:, 0] - HX[i], do_xy[:, 1] - HY[i])) < 40000
    rules = [
        ("nuclear", nuke[i]), ("aeropuerto", airp[i]), ("puerto", portc[i]),
        ("vino", i in set(do_hex) or (clc[i] == 221 and near_do)),
        ("jamón", i in jam_hex or (clc[i] == 244 and coverShare[i] >= 0.4)),
        ("mina", pozos[i] >= 1 or canteras[i] >= QUARRY_MIN),
        ("eólica", cnt["windTurbines"][i] >= 10),
        ("solar", solarMwH[i] >= 20 or cnt["solarFarms"][i] >= 3),
        ("naranjas", clc[i] == 222 and HPROV[i] in VALMUR),
        ("aceite", clc[i] == 223),
        ("pesca", coast[i] and (fishp[i] or cnt["marinas"][i] >= 1)),
        ("castillo", cnt["castles"][i] >= 3),
    ]
    for k, ok in rules:
        if ok:
            res[i] = RI[k]
            break
RES_COUNTS = {k: 0 for k in RES}
RES_COUNTS.update(Counter(RES[r] for r in res if r is not None))
log("resources:", RES_COUNTS)
log("mina diag: hexes with >=1 pozo", int((pozos >= 1).sum()), "| canteras>=k:", {k: int((canteras >= k).sum()) for k in (3, 4, 5, 6, 8)})

# ------------------------------------------------------------------ cities
CAPS_PROV = ['28079', '08019', '46250', '41091', '50297', '29067', '30030', '07040', '35016', '48020', '03014', '14021',
             '47186', '01059', '15030', '18087', '33044', '38038', '31201', '04013', '20069', '09059', '02003', '39075',
             '12040', '26089', '06015', '37274', '21041', '25120', '43148', '24089', '11012', '23050', '32054', '17079',
             '27028', '10037', '19130', '45168', '36038', '34120', '13034', '49275', '05019', '16078', '22125', '40194',
             '42173', '44216', '51001', '52001']
CAPS_CCAA = {'41091', '50297', '33044', '07040', '35016', '38038', '39075', '47186', '45168', '08019', '46250', '06083',
             '15078', '30030', '31201', '01059', '26089', '51001', '52001'}
city_codes = sorted({c for c in CODES if (mpop(c) or 0) >= 20000} | set(CAPS_PROV) | set(CAPS_CCAA),
                    key=lambda c: (-(mpop(c) or 0), c))  # code breaks ties: set order changes between runs
log(f"cities: {len(city_codes)}")


def center_ll(c):
    d = CM.get(c) or {}
    if d.get("wd_lon") is not None:
        return d["wd_lon"], d["wd_lat"], "wikidata"
    return MUN[c]["lon"], MUN[c]["lat"], "repr"


cityHex = {}
hexCity = [None] * N
for c in city_codes:
    lon, lat, _ = center_ll(c)
    h = geo.lonlat_to_hex(lon, lat, snap_km=8)
    if h is None or (h not in [x for x, _ in W[c]] and MUN[c]["prov"] != HPROV[h]):
        h = MAINHEX[c]
    cand = [h] + [x for x, _ in sorted(W[c], key=lambda t: -t[1]) if x != h]
    chosen = next((x for x in cand if hexCity[x] is None), None)
    if chosen is None:
        for k in (1, 2):
            free = [x for x in ring(h, k) if hexCity[x] is None]
            if free:
                chosen = min(free, key=lambda x: math.hypot(HX[x] - HX[h], HY[x] - HY[h]))
                break
    if chosen is None:
        chosen = h
    cityHex[c] = chosen
    if hexCity[chosen] is None:
        hexCity[chosen] = c
log(f"cities with own hex: {sum(1 for x in hexCity if x)}/{len(city_codes)}")

# cities: climate and elevation from the city hex, not from the hex holding most of the term (often the mountains:
# Nerja's main hex is in the Sierra de Almijara). The altitude epithet prefers Wikidata's elevation of the town (P2044).
_elev_src = Counter()
for c in city_codes:
    h = cityHex[c]
    for f in CLIM:
        MT[c][f] = float(CLIM[f][h])
    MT[c]["elev"] = G["elev"][h]
    MT[c]["hex"] = h
    cand = [e for e in wd_best(WD_ELEV.get(c, {})) if -50 <= e <= 3000]
    e = min(cand, key=lambda x: abs(x - G["elev"][h])) if cand else None  # several values: the one closest to the city hex
    if e is not None and abs(e - G["elev"][h]) > 600:
        # a coastal town far below its mountainous hex is normal (Nerja); a town far above its hex is a Wikidata slip
        log(f"  elev: {MUN[c]['name']} Wikidata {e:.0f} m vs city hex {G['elev'][h]:.0f} m" + (" -> rejected" if e > G["elev"][h] else ""))
        if e > G["elev"][h]:
            e = None
    if e is not None:
        MT[c]["elevCity"], MT[c]["elevCitySrc"] = e, "wd"
    else:
        MT[c]["elevCity"], MT[c]["elevCitySrc"] = G["elev"][h], "hex"
    _elev_src[MT[c]["elevCitySrc"]] += 1
log("city elevation source:", dict(_elev_src))

# ------------------------------------------------------------------ wonders
WONDERS = []
hexWonder = [None] * N
muni_of = {}  # layer index -> muni


def place_wonder(h, alt=()):
    if h is None or h < 0:
        return None
    for x in [h] + list(alt):
        if x is not None and x >= 0 and hexWonder[x] is None:
            return x
    for k in (1, 2, 3):
        free = [x for x in ring(h, k) if hexWonder[x] is None]
        if free:
            return min(free, key=lambda x: math.hypot(HX[x] - HX[h], HY[x] - HY[h]))
    return h


# short = the name the map prints (at most 28 characters), written by hand from the official name; a name that already fits is
# its own short name. Keyed by the frozen wonder id.
WONDER_SHORT = {
    "w_unesco_310": "Cueva de Altamira", "w_unesco_311": "Acueducto de Segovia", "w_unesco_312": "Monumentos de Oviedo",
    "w_unesco_314": "Alhambra y Albaicín", "w_unesco_318": "Monasterio de El Escorial", "w_unesco_347": "Ciudad vieja de Santiago",
    "w_unesco_348": "Ciudad vieja de Ávila", "w_unesco_378": "Mudéjar de Aragón", "w_unesco_383": "Catedral y Alcázar",
    "w_unesco_417": "Ibiza", "w_unesco_522": "Úbeda y Baeza", "w_unesco_664": "Mérida romana",
    "w_unesco_665": "Monasterio de Guadalupe", "w_unesco_669": "Caminos de Santiago", "w_unesco_781": "Ciudad histórica de Cuenca",
    "w_unesco_804": "Palau de la Música", "w_unesco_805": "San Millán de Yuso y Suso", "w_unesco_866": "Arte rupestre de Siega Verde",
    "w_unesco_874": "Arte rupestre mediterráneo", "w_unesco_875": "Tarraco", "w_unesco_876": "Universidad de Alcalá",
    "w_unesco_988": "Románico del Valle de Boí", "w_unesco_989": "Atapuerca", "w_unesco_1133": "Hayedos primarios de Europa",
    "w_unesco_1313": "Mercurio de Almadén", "w_unesco_1371": "Sierra de la Tramontana", "w_unesco_1501": "Dólmenes de Antequera",
    "w_unesco_1528": "Menorca talayótica", "w_unesco_1560": "Medina Azahara", "w_unesco_1578": "Risco Caído",
    "w_unesco_1618": "Paseo del Prado y Retiro",
    "w_pn_1": "P. N. Sierra de Guadarrama", "w_pn_2": "P. N. Picos de Europa", "w_pn_5": "P. N. Sierra Nevada",
    "w_pn_7": "P. N. Aigüestortes", "w_pn_8": "P. N. Islas Atlánticas", "w_pn_10": "P. N. Caldera de Taburiente",
    "w_pn_11": "P. N. Tablas de Daimiel", "w_pn_14": "P. N. Sierra de las Nieves", "w_pn_15": "P. N. Cabrera",
    "w_top_0": "Sagrada Família", "w_top_5": "Museo Reina Sofía", "w_top_8": "Museo Thyssen-Bornemisza",
    "w_top_14": "Ciudad de las Artes", "w_meme_10": "Sede de Mercadona", "w_meme_11": "El Puerto de Santa María",
}
SHORT_MAX = 28


def add_wonder(wid, name, kind, h, muni, rule, stat, source, alt=()):
    hh = place_wonder(h, alt)
    if hh is None:
        log("wonder without hex dropped:", name)
        return None
    city = muni if muni in cityHex else None
    w = {"id": wid, "name": name, "kind": kind, "hex": int(hh), "x": int(HX[hh]), "y": int(HY[hh]), "city": city,
         "rule": rule, "stat": stat, "source": source,
         "short": WONDER_SHORT.get(wid) or (name if len(name) <= SHORT_MAX else name[:SHORT_MAX - 1].rstrip() + "…")}
    WONDERS.append(w)
    hexWonder[hh] = wid
    return w


def km(lon1, lat1, lon2, lat2):
    dx = (lon1 - lon2) * math.cos(math.radians((lat1 + lat2) / 2)) * 111.32
    dy = (lat1 - lat2) * 110.57
    return math.hypot(dx, dy)


def cur_id(layer, it):
    """frozen wonder id of a curated item: culture.json carries it as the field "id" (never its position in the list)"""
    return it[cult["points"][layer]["fields"].index("id") + 2]


un_items = CP["unesco"]
tv_items = CP["topVisited"]
np_items = CP["nationalParks"]
tv_merged = set()
np_merged = set()
parts_by_site = defaultdict(list)
for it, h in zip(CP["unescoParts"], PHEX["cult:unescoParts"]):
    if h >= 0:
        parts_by_site[it[3]].append(h)
for k, (it, h) in enumerate(zip(un_items, PHEX["cult:unesco"])):
    lon, lat, name, typ, year, whs = it[:6]
    # the city view prints "stat · rule": stat = the visitor figure (if any), rule = the UNESCO listing, never both twice
    # (no figure: stat = the listing and rule only adds what is new, so "stat · rule" reads as one sentence)
    unesco_txt = f"Patrimonio Mundial UNESCO desde {year}" + (" (bien mixto)" if typ == "mixto" else "")
    stat, rule, merged = unesco_txt, "", None
    for j, tv in enumerate(tv_items):
        if tv[3] and km(lon, lat, tv[0], tv[1]) < 1.0:
            stat = ("" if tv[2] == name else f"{tv[2]}: ") + f"{fmtM(tv[3])} visitantes ({tv[4]})"
            rule, merged = unesco_txt, "memoria oficial"
            tv_merged.add(j)
            break
    if typ in ("natural", "mixto"):
        for j, p in enumerate(np_items):
            if km(lon, lat, p[0], p[1]) < 15:
                stat = ("" if p[2] == name else f"{p[2]}: ") + f"{fmtM(p[3])} visitantes ({p[4]}, OAPN)"
                rule, merged = unesco_txt, "OAPN"
                np_merged.add(j)
                break
    kind = "natural" if typ in ("natural", "mixto") else "cultural"
    rule = rule or f"Uno de los {len(un_items)} de España"  # every one is a wonder; stat already says «Patrimonio Mundial»
    add_wonder(f"w_unesco_{whs}", name, kind, int(h), PMUNI["cult:unesco"][k], rule, stat,
               "Wikidata (P757) / UNESCO" + (f" + {merged}" if merged else ""),
               alt=parts_by_site.get(whs, []))
for j, (it, h) in enumerate(zip(np_items, PHEX["cult:nationalParks"])):
    if j in np_merged:
        continue
    add_wonder(cur_id("nationalParks", it), it[2], "natural", int(h), PMUNI["cult:nationalParks"][j],
               f"Parque Nacional (declarado {it[5]}) · nº {j + 1} de 16 en visitantes", f"{fmtM(it[3])} visitantes ({it[4]})",
               "OAPN, Visitantes a los Parques Nacionales 2025")
for j, (it, h) in enumerate(zip(tv_items, PHEX["cult:topVisited"])):
    if j in tv_merged:
        continue
    vis = it[3]
    if not vis:  # no visitor figure: skip if it is already inside a UNESCO wonder (site point or component)
        near = [u for u in un_items if km(it[0], it[1], u[0], u[1]) < 3.0] + \
               [u for u in CP["unescoParts"] if km(it[0], it[1], u[0], u[1]) < 1.0]
        if near:
            log(f"topVisited without figure covered by UNESCO, skipped: {it[2]}")
            continue
    kind = "moderna" if it[5] == "moderna" else "cultural"
    add_wonder(cur_id("topVisited", it), it[2], kind, int(h), PMUNI["cult:topVisited"][j],
               "Entre los monumentos/museos más visitados de España" if vis else "Icono muy visitado (lista curada)",
               f"{fmtM(vis)} visitantes ({it[4]})" if vis else "Sin recuento oficial de visitantes", it[6] if len(it) > 6 else "curado")


def aforo(it, noun=""):
    """LaLiga capacity text. culture.json notes: the Camp Nou reopened in Nov 2025 with partial capacity and its
    Wikidata capacity (P1083) is the planned one."""
    n = fmt(it[4]) + (f" {noun}" if noun else "")
    if "Camp Nou" in it[3]:
        return n + (" previstas" if noun else " previstos") + "; en obras, aforo parcial en 2025-26"
    return n


for j, (it, h) in enumerate(zip(CP["laliga"], PHEX["cult:laliga"])):
    if it[4] and it[4] >= 50000:
        add_wonder(cur_id("laliga", it), it[3], "moderna", int(h), PMUNI["cult:laliga"][j],
                   "Estadio de LaLiga 2025-26 con aforo ≥ 50.000", f"Aforo {aforo(it)} · {it[2]}", "Wikidata (P1083)")
for j, (it, h) in enumerate(zip(CP["memeSpots"], PHEX["cult:memeSpots"])):
    add_wonder(cur_id("memeSpots", it), it[2], "meme", int(h), PMUNI["cult:memeSpots"][j],
               "Maravilla meme (lugar real, lista curada)", it[3], "Curado (TAIFAS)")
log(f"wonders: {len(WONDERS)} ({dict(Counter(w['kind'] for w in WONDERS))}); merged topVisited {len(tv_merged)}, parks {len(np_merged)}")
wonders_by_city = defaultdict(list)
for w in WONDERS:
    if w["city"]:
        wonders_by_city[w["city"]].append(w["id"])

# ------------------------------------------------------------------ city details
NAT_BIZ = {k[6:]: v for k, v in ENAT.items() if k.startswith("bizSh_")}
BIZ_LABELS = {"ind": "Industria", "constr": "Construcción", "comtrhost": "Comercio, transporte y hostelería",
              "ict": "Información y comunicaciones", "fin": "Finanzas y seguros", "inmo": "Inmobiliarias",
              "prof": "Profesionales y técnicas", "edusan": "Educación, sanidad y servicios sociales",
              "otros": "Otros servicios personales", "serv": "Resto de servicios"}
GVA_LABELS = {"agri": "Agricultura, ganadería y pesca", "ind": "Industria", "constr": "Construcción",
              "trade": "Comercio, transporte, hostelería e info.", "biz": "Finanzas, inmobiliarias y profesionales",
              "pub": "AAPP, educación, sanidad y ocio"}
# municipality-level containment of special points
airport_city = {}
for j, (it, c) in enumerate(zip(OSMP["airports"], PMUNI["osm:airports"])):
    if not it[3]:
        continue
    if c in cityHex:
        airport_city.setdefault(c, []).append((it[2], it[3], 0.0))
        continue
    best = None
    for cc in city_codes:
        lon, lat, _ = center_ll(cc)
        d = km(it[0], it[1], lon, lat)
        if d < 25 and (best is None or (mpop(cc) or 0) > (mpop(best[0]) or 0)):
            best = (cc, d)
    if best:
        airport_city.setdefault(best[0], []).append((it[2], it[3], best[1]))
ports_city = defaultdict(list)
for it, c in zip(OSMP["ports"], PMUNI["osm:ports"]):
    if c and it[3] not in ("marina", "shipyard"):
        ports_city[c].append(it)
mil_city = Counter(c for it, c in zip(OSMP["military"], PMUNI["osm:military"]) if c and it[3] in ("barracks", "base", "airfield", "naval_base", "office", "military"))
liga_city = defaultdict(list)
for it, c in zip(CP["laliga"], PMUNI["cult:laliga"]):
    if c:
        liga_city[c].append(it)
for c in liga_city:  # the biggest stadium in town (a provisional venue does not count as the club's home)
    liga_city[c].sort(key=lambda it: ("provisional" in it[3].lower(), -(it[4] or 0)))
unesco_city = defaultdict(list)
for it, c in zip(un_items, PMUNI["cult:unesco"]):
    if c:
        unesco_city[c].append((it[2], it[3]))  # (name, cultural|natural|mixto)
cath_city = defaultdict(list)
_CATH = re.compile(r"catedral|katedral|\bseu\b|\bseo\b", re.I)  # OSM also tags basilicas/parishes/ermitas as cathedrals
for it, c in zip(OSMP["cathedrals"], PMUNI["osm:cathedrals"]):
    if c and it[2] and _CATH.search(it[2]):
        cath_city[c].append(it[2])
_SECOND = ("rtodox", "nglican", "vang", "astrense", "Redentor", "Rumana", "Griega", "Parr")
for c in cath_city:  # main (Catholic see) cathedral first
    cath_city[c].sort(key=lambda n: (any(s in n for s in _SECOND), not n.lower().startswith(("catedral", "seu", "seo", "catedral"))))


def _norm(s):
    s = unicodedata.normalize("NFD", str(s).lower())
    return "".join(ch for ch in s if unicodedata.category(ch) != "Mn")


_ART = re.compile(r"^(?:(?:el|la|los|las|els|les|es|sa|ses|a|o|os|as)\s+|l')", re.I)
def names_city(text, c):
    """does text mention municipality c by name (any of its official forms, without leading article)?"""
    t = _norm(text)
    aliases = {_norm(_ART.sub("", p.strip())) for p in MUN[c]["name"].split("/") if len(p.strip()) >= 4}
    return any(re.search(r"\b" + re.escape(a) + r"\b", t) for a in aliases)


_PORT_OP = re.compile(r"terminal|\bapm\b|noatum|marina|varadero|nautic|club", re.I)
for c in list(ports_city):
    # a port named after another of the cities belongs to that city (Pontevedra's OSM "Porto de Marín")
    keep = [it for it in ports_city[c] if names_city(it[2], c) or not any(names_city(it[2], o) for o in city_codes if o != c)]
    # proper "Puerto/Port/Porto de ..." first; terminal operators and marinas last
    keep.sort(key=lambda it: (bool(_PORT_OP.search(str(it[2]))), not str(it[2]).lower().startswith(("puerto", "port")), str(it[2])))
    if keep:
        ports_city[c] = keep
    else:
        del ports_city[c]
PORT_CAT = {"container": "contenedores", "fishing": "pesquero", "ferry": "ferris", "cargo": "mercancías", "tanker": "petroleros",
            "roro": "ro-ro"}

# ranking metrics among cities
CITY_METRICS = {  # rankings are among the cities only, hence "la ciudad más ..."
    "barsPer10k": ("Tierra de tapeo: {v} bares en OSM por cada 10.000 habitantes", "La ciudad más tapeadora: {v} bares en OSM por cada 10.000 habitantes", 1, True),
    "touristNightsPc": ("Imán de turistas: {v} pernoctaciones turísticas por habitante", "La ciudad más turística: {v} pernoctaciones por habitante", 1, True),
    "incomePerson": ("Bolsillo holgado: {v} € de renta neta por persona", "La ciudad más pudiente: {v} € de renta neta por persona", 0, True),
    "age65": ("Club de la petanca: el {v} % tiene 65 años o más", "La ciudad más veterana: el {v} % tiene 65 años o más", 1, True),
    "under18": ("Cantera de chavales: el {v} % tiene menos de 18 años", "La ciudad más joven: el {v} % tiene menos de 18 años", 1, True),
    "foreign": ("Babel local: el {v} % de su población es extranjera", "La ciudad más internacional: el {v} % de su población es extranjera", 1, True),
    "popChange": ("En pleno estirón: {v} % más vecinos que en 2001", "La ciudad que más crece: {v} % más vecinos que en 2001", 0, True),
    "tmaxJul": ("Sartén oficial: {v} °C de máxima media en julio", "La ciudad sartén: {v} °C de máxima media en julio, la que más", 1, True),
    "tminJan": ("¡Abrígate! {v} °C de mínima media en enero", "La ciudad nevera: {v} °C de mínima media en enero, la que menos", 1, False),
    "sunHours": ("Vitamina D de serie: {v} horas de sol al año", "La ciudad más soleada: {v} horas de sol al año", 0, True),
    "precipYear": ("Paraguas obligatorio: {v} mm de lluvia al año", "La ciudad más pasada por agua: {v} mm de lluvia al año", 0, True),
    "churchesPer10k": ("Fe a raudales: {v} templos en OSM por cada 10.000 habitantes", "La ciudad más devota: {v} templos en OSM por cada 10.000 habitantes", 1, True),
    "roundaboutsPer100km2": ("Rotondismo militante: {v} rotondas en OSM por 100 km²", "La ciudad reina de las rotondas: {v} rotondas en OSM por 100 km²", 0, True),
    "elevCity": ("Mirador de España: {v} m {u}", "La ciudad más alta: {v} m {u}", 0, True),
    "dens": ("Lata de sardinas: {v} hab/km²", "La ciudad más apretada: {v} hab/km²", 0, True),
}
ELEV_UNIT = {"wd": "sobre el nivel del mar (Wikidata)", "hex": "de altitud media de su hexágono"}
city_pct = {}
city_rank1 = {}
for mkey, (_, _, _, hi) in CITY_METRICS.items():
    vals = np.array([MT[c].get(mkey, np.nan) if MT[c].get(mkey) is not None else np.nan for c in city_codes], float)
    if mkey == "touristNightsPc":
        vals = np.where(np.isfinite(vals), vals, np.nan)
    p = pctrank(vals if hi else -vals)
    city_pct[mkey] = dict(zip(city_codes, p))
    m = np.isfinite(vals)
    if m.any():
        idx = int(np.nanargmax(vals) if hi else np.nanargmin(vals))
        city_rank1[mkey] = city_codes[idx]
CITY_FIXED = {
    "28079": "Capital del Reino y del Kilómetro 0: {pop} vecinos y {bars} bares en OSM",
    "08019": "La de Gaudí: {pop} vecinos en {area} km² ({dens} hab/km²)",
    "46250": "Capital de la paella: {pop} vecinos y {bars} bares en OSM",
    "41091": "La sartén con azahar: {tmax} °C de máxima media en julio",
    "50297": "La del cierzo y el Ebro: {pop} vecinos a medio camino de todo",
    "29067": "Capital de la Costa del Sol: {nights} pernoctaciones turísticas al año",
    "51001": "Ciudad autónoma a un ferry de distancia: {pop} vecinos",
    "52001": "Ciudad autónoma en el norte de África: {pop} vecinos",
    "44216": "Sí, Teruel existe: {pop} vecinos y {age65} % de 65 años o más",
    "42173": "Capital de la España vaciada: su provincia tiene {pdens} hab/km²",
}


def city_vars(c):
    t = MT[c]
    return {"pop": fmt(t.get("pop")), "bars": fmt(t.get("bars", 0)), "area": fmt(t.get("area", 0)), "dens": fmt(t.get("dens", 0)),
            "tmax": fmt(t.get("tmaxJul"), 1), "nights": fmtM((t.get("hotelNights") or 0) + (t.get("aptNights") or 0)),
            "age65": fmt(t.get("age65"), 1),
            "pdens": fmt(PROVPOP[MUN[c]["prov"]] / max(1e-9, sum(MT[x].get("area") or 0 for x in CODES if MUN[x]["prov"] == MUN[c]["prov"])), 1)}


def mval(c, k):
    v = MT[c].get(k)
    _, _, nd, _ = CITY_METRICS[k]
    return fmt(v, nd)


def mtext(c, k, which):
    return CITY_METRICS[k][which].format(v=mval(c, k), u=ELEV_UNIT.get(MT[c].get("elevCitySrc"), ""))


FIXED_FIRST = {"28079", "44216", "42173"}


def fixed_ok(c):
    # "Capital de la España vaciada" only while Soria itself is losing people (its province is; the city grew)
    return c in CITY_FIXED and not (c == "42173" and (MT[c].get("popChange") or 0) >= 0)


def epithet(c):
    t = MT[c]
    if c in FIXED_FIRST and fixed_ok(c):
        return CITY_FIXED[c].format(**city_vars(c))
    for mkey, cc in city_rank1.items():
        if cc == c and t.get(mkey) is not None:
            return mtext(c, mkey, 1)
    if fixed_ok(c):
        return CITY_FIXED[c].format(**city_vars(c))
    best = None
    for mkey in CITY_METRICS:
        p = city_pct[mkey].get(c)
        if p is not None and np.isfinite(p) and t.get(mkey) is not None and (best is None or p > best[1]):
            best = (mkey, p)
    if best and best[1] >= 0.9:  # same bar for every city: a big city with no standout metric gets no epithet
        return mtext(c, best[0], 0)
    return None


# thresholds for districts (city distributions)
def city_q(field, q):
    v = [MT[c][field] for c in city_codes if MT[c].get(field) is not None]
    return float(np.quantile(v, q)) if v else None


Q_BARS = city_q("barsPer10k", 0.8)
Q_TOUR = city_q("touristNightsPc", 0.6)
Q_MUSE = 10


def lq_biz(c, k):
    t = MT[c]
    sh = t.get("bizSh_" + k)
    if sh is None or not NAT_BIZ.get(k):
        return None, None
    return sh, sh / NAT_BIZ[k]


def districts(c):
    t = MT[c]
    p = MUN[c]["prov"]
    ep = EP.get(p) or {}
    out = []
    if t.get("universities", 0) >= 3:
        out.append({"key": "campus", "label": "Campus", "icon": "🎓", "reason": f"{fmt(t['universities'])} sedes universitarias en OSM"})
    if ports_city.get(c):
        it = ports_city[c][0]
        cat = PORT_CAT.get(it[3], it[3]) if it[3] else None
        out.append({"key": "puerto", "label": "Puerto", "icon": "⚓", "reason": f"{it[2]} (OSM{', ' + cat if cat else ''})"})
    if airport_city.get(c):
        nm, iata, d = airport_city[c][0]
        out.append({"key": "aeropuerto", "label": "Aeropuerto", "icon": "✈️",
                    "reason": f"{nm} ({iata})" + (f", a {fmt(d)} km del centro" if d >= 1 else "")})
    sh, lq = lq_biz(c, "ind")
    if lq is not None and lq >= 1.5:
        out.append({"key": "industria", "label": "Zona Industrial", "icon": "🏭", "reason": f"{fmt(sh * 100, 1)} % de empresas industriales (LQ {fmt(lq, 2)}, DIRCE {Y_DIRCE})", "lq": rnd(lq, 2)})
    elif lq is None and ep.get("gvaLq_ind", 0) >= 1.5:
        out.append({"key": "industria", "label": "Zona Industrial", "icon": "🏭", "reason": f"La industria pesa {fmt(ep['gvaSh_ind'] * 100, 1)} % del VAB provincial (LQ {fmt(ep['gvaLq_ind'], 2)}, Eurostat 2023)", "lq": rnd(ep["gvaLq_ind"], 2), "level": "prov"})
    sh, lq = lq_biz(c, "fin")
    if lq is not None and lq >= 1.3:
        out.append({"key": "financiero", "label": "Distrito Financiero", "icon": "🏦", "reason": f"{fmt(sh * 100, 1)} % de empresas financieras y de seguros (LQ {fmt(lq, 2)}, DIRCE {Y_DIRCE})", "lq": rnd(lq, 2)})
    sh, lq = lq_biz(c, "ict")
    if lq is not None and lq >= 1.3:
        out.append({"key": "tech", "label": "Barrio Tech", "icon": "💻", "reason": f"{fmt(sh * 100, 1)} % de empresas de información y comunicaciones (LQ {fmt(lq, 2)}, DIRCE {Y_DIRCE})", "lq": rnd(lq, 2)})
    if t.get("touristNightsPc") is not None and Q_TOUR is not None and t["touristNightsPc"] >= Q_TOUR:
        out.append({"key": "guirilandia", "label": "Zona Turística", "icon": "🧳", "reason": f"{fmt(t['touristNightsPc'], 1)} pernoctaciones turísticas por habitante (INE {Y_TOUR})"})
    if t.get("barsPer10k") is not None and Q_BARS is not None and t["barsPer10k"] >= Q_BARS and t.get("bars", 0) >= 20:
        out.append({"key": "tapeo", "label": "Zona de Tapeo", "icon": "🍤", "reason": f"{fmt(t['bars'])} bares ({fmt(t['barsPer10k'], 1)} por 10.000 hab, OSM)"})
    if mil_city.get(c):
        out.append({"key": "cuartel", "label": "Cuartel", "icon": "🪖", "reason": plural(mil_city[c], "instalación militar", "instalaciones militares") + " en OSM"})
    if liga_city.get(c):
        it = liga_city[c][0]
        out.append({"key": "estadio", "label": "Estadio", "icon": "🏟️", "reason": f"{it[2]} · {it[3]} ({aforo(it, 'plazas')})"})
    un_cult = [n for n, typ in unesco_city.get(c, []) if typ not in ("natural", "mixto")]
    un_nat = [n for n, typ in unesco_city.get(c, []) if typ in ("natural", "mixto")]
    if un_cult:
        out.append({"key": "historico", "label": "Centro Histórico", "icon": "🏛️", "reason": "Patrimonio Mundial: " + un_cult[0]})
    elif t.get("bic", 0) >= 10:
        out.append({"key": "historico", "label": "Centro Histórico", "icon": "🏛️", "reason": f"{fmt(t['bic'])} Bienes de Interés Cultural (Wikidata)"})
    if un_nat:
        out.append({"key": "paraje", "label": "Paraje Natural", "icon": "🏞️", "reason": "Patrimonio Mundial: " + un_nat[0]})
    if cath_city.get(c):
        out.append({"key": "catedral", "label": "Catedral", "icon": "⛪", "reason": cath_city[c][0] + " (OSM)"})
    if t.get("museums", 0) >= Q_MUSE:
        out.append({"key": "museos", "label": "Barrio de Museos", "icon": "🖼️", "reason": f"{fmt(t['museums'])} museos en OSM"})
    if t.get("beaches", 0) >= 3:
        out.append({"key": "playa", "label": "Paseo Marítimo", "icon": "🏖️", "reason": f"{fmt(t['beaches'])} playas con nombre en OSM"})
    h = cityHex[c]
    if cover[h] in FARM and ep.get("empLq_agri", 0) >= 1.5:
        out.append({"key": "huerta", "label": "Huerta", "icon": "🥬", "reason": f"Empleo agrario provincial {fmt(ep['empLq_agri'], 1)}× la media (Eurostat 2023); uso del suelo: {COVER[cover[h]]}", "lq": rnd(ep["empLq_agri"], 2), "level": "prov"})
    if t.get("windTurbines", 0) >= 10:
        out.append({"key": "molinos", "label": "Parque Eólico", "icon": "🌬️", "reason": f"{fmt(t['windTurbines'])} aerogeneradores en el término (OSM)"})
    for d in out:  # level = the data that proves it: the city's own ("muni") or its province's ("prov", e.g. Huerta)
        d.setdefault("level", "muni")
    return out[:8]


def citizens(c):
    t = MT[c]
    full = ["ind", "constr", "comtrhost", "ict", "fin", "inmo", "prof", "edusan", "otros"]
    four = ["ind", "constr", "comtrhost", "serv"]
    for keys in (full, four):
        if all(t.get("bizSh_" + k) is not None for k in keys):
            rows = [{"label": BIZ_LABELS[k], "share": rnd(t["bizSh_" + k], 4), "natShare": rnd(NAT_BIZ[k], 4),
                     "lq": rnd(t["bizSh_" + k] / NAT_BIZ[k], 2)} for k in keys if NAT_BIZ.get(k)]
            return rows, f"Empresas activas por actividad principal: {fmt(t.get('biz'))} empresas (INE DIRCE {Y_DIRCE}) frente a la media de España"
    p = MUN[c]["prov"]
    ep = EP.get(p) or {}
    rows = [{"label": GVA_LABELS[k], "share": rnd(ep["gvaSh_" + k], 4), "natShare": rnd(ENAT.get("gvaSh_" + k), 4),
             "lq": rnd(ep.get("gvaLq_" + k), 2)} for k in GVA_LABELS if ep.get("gvaSh_" + k) is not None and ENAT.get("gvaSh_" + k)]
    return rows, f"Sin desglose municipal publicado: VAB por rama de la provincia de {PROVN.get(p)} (Eurostat 2023)"


def fun_facts(c):
    t = MT[c]
    out = []
    if t.get("age65"):
        q = 100 / t["age65"]
        if abs(q - round(q)) <= 0.05:
            lead, n = "1 de cada", round(q)
        elif q >= 2 and t["age65"] >= 0.9 * 100 / math.floor(q):  # 31,1 % -> casi 1 de cada 3
            lead, n = "Casi 1 de cada", math.floor(q)
        else:  # "más de 1 de cada n" must stay true: 22,4 % -> más de 1 de cada 5
            lead, n = "Más de 1 de cada", math.ceil(q - 0.05)
        out.append(f"{lead} {n} vecinos tiene 65 años o más ({fmt(t['age65'], 1)} %, INE ADRH 2024).")
    # OSM is a volunteer map, not a census: only quote bar ratios where the town looks reasonably mapped
    if t.get("bars", 0) >= 20 and t.get("barsPer10k", 0) >= 5:
        out.append(f"En OpenStreetMap figura un bar por cada {fmt(t['pop'] / t['bars'])} habitantes ({plural(t['bars'], 'bar mapeado', 'bares mapeados')}).")
    if t.get("churches") and t.get("bars") and t["bars"] + t["churches"] >= 20:
        r = t["bars"] / t["churches"]
        verdict = "empate técnico" if round(r, 1) == 1 else "gana el bar" if r > 1 else "gana la iglesia"
        out.append(f"Ratio bar/iglesia en OSM: {fmt(r, 1)} ({verdict}).")
    if t.get("popChange") is not None:
        pc = t["popChange"]
        out.append(f"{'Ha ganado' if pc >= 0 else 'Ha perdido'} un {fmt(abs(pc), 1)} % de población desde 2001 (INE).")
    if t.get("roundabouts"):
        out.append(f"{fmt(t['roundabouts'])} rotondas en el término municipal (OSM).")
    if t.get("mercadonaKm") is not None:
        if t.get("mercadona"):
            out.append(f"{fmt(t['mercadona'])} Mercadona en el término: la abuela no tiene que coger el coche.")
        else:
            out.append(f"El Mercadona más cercano queda a {fmt(t['mercadonaKm'], 1)} km en línea recta.")
    if t.get("tmaxJul") is not None:
        out.append(f"Julio: {fmt(t['tmaxJul'], 1)} °C de máxima media; enero: {fmt(t['tminJan'], 1)} °C de mínima (2015-2024)."
                   + (f" Unas {fmt(round(t['sunHours'], -1))} horas de sol al año." if t.get("sunHours") is not None else ""))
    return out[:5]


CITIES = []
for c in city_codes:
    t = MT[c]
    pop = t.get("pop") or 0
    tier = 1 if pop >= 500000 else 2 if pop >= 100000 else 3 if pop >= 50000 else 4
    cap = "estado" if c == "28079" else "ccaa" if c in CAPS_CCAA else "prov" if c in CAPS_PROV else None
    h = cityHex[c]
    cit, cnote = citizens(c)
    CITIES.append({
        "id": c, "name": MUN[c]["name"], "prov": MUN[c]["prov"], "provName": PROVN.get(MUN[c]["prov"]),
        "ccaa": MUN[c]["ccaa"], "ccaaName": CCAAN.get(MUN[c]["ccaa"]), "hex": int(h), "x": int(HX[h]), "y": int(HY[h]),
        "pop": int(pop), "tier": tier, "capital": cap, "epithet": epithet(c), "districts": districts(c),
        "citizens": cit, "citizensNote": cnote,
        "yields": {k: int(v[h]) for k, v in Y.items()},
        "stats": {"income": rnd(t.get("incomePerson"), 0), "age65": rnd(t.get("age65"), 1), "foreign": rnd(t.get("foreign"), 1),
                  "unemp": rnd((SP.get(MUN[c]["prov"]) or {}).get("unemp"), 1), "bars": int(t.get("bars", 0)),
                  "churches": int(t.get("churches", 0))},
        "wonders": wonders_by_city.get(c, []), "fun": fun_facts(c),
    })
CITY_BY = {c["id"]: c for c in CITIES}

# ------------------------------------------------------------------ hexes.json
cols = {
    "id": list(range(N)), "x": [int(round(v)) for v in HX], "y": [int(round(v)) for v in HY],
    "muni": G["muni"], "muniName": G["muniName"], "prov": HPROV, "ccaa": HCCAA,
    "terrain": G["terrain"], "cover": G["cover"], "elev": [rnd(v, 0) for v in G["elev"]], "coast": G["coast"], "river": G["river"],
    "city": hexCity, "wonder": hexWonder, "resource": res,
}
cols.update({k: [int(x) for x in v] for k, v in Y.items()})
LENS_COLS = {
    "pop": (popH, 0), "dens": (densH, 1), "income": (rateH["incomePerson"], 0), "unemp": (unempH, 1), "gdpPc": (gdpPcH, 0),
    "age65": (rateH["age65"], 1), "foreign": (rateH["foreign"], 1), "tertiary": (tertiaryH, 1), "lifeExp": (lifeExpH, 2),
    "precipYear": (CLIM["precipYear"], 0), "tmaxJul": (CLIM["tmaxJul"], 1), "tminJan": (CLIM["tminJan"], 1),
    "hotDays": (CLIM["hotDays"], 0), "frostDays": (CLIM["frostDays"], 0), **({"sunHours": (CLIM["sunHours"], 0)} if SUN else {}), "quakes": (quakesH, 0), "fireHa": (fireHaH, 0),
    "barsPer10k": (barsPer10kH, 1), "barChurch": (barChurchH, 2), "roundabouts100": (roundH, 1), "mercadonaKm": (mercKmH, 1),
    "popChange": (popChangeH, 1), "guiri": (guiriH, 2), "windTurbines": (cnt["windTurbines"], 0), "castles": (cnt["castles"], 0),
    "churchesPer10k": (churchesPer10kH, 1), "bars": (cnt["bars"], 0), "churches": (cnt["churches"], 0),
    "gini": (rateH["gini"], 1), "ageMean": (rateH["ageMean"], 1), "hhSingle": (rateH["hhSingle"], 1),
    "youthVsOld": (rateH["under18"] - rateH["age65"], 1), "military": (cnt["military"], 0),
    "lidlVsMercKm": (lidlKmH - mercKmH, 1), "motherAge": (motherAgeH, 2), "popChange21": (popChange21H, 1),
}
for k, arr in (("eduHigher", eduHigherH), ("unempRegPct", unempRegPctH)):  # round 3, only when the census came
    if np.isfinite(arr).any():
        LENS_COLS[k] = (arr, 1)
for k, (arr, nd) in LENS_COLS.items():
    cols[k] = nan2none(arr, nd)
# axial (q, r) of the lattice, (0, 0) = Puerta del Sol (Canarias already shifted into its box); inset 1 = Canarias
cols.update({"q": G["q"], "r": G["r"], "inset": G["inset"]})
hexes = {"hexR": grid["hexR"], "orient": "pointy", "bbox": grid["bbox"],
         "insets": [{"id": i["id"], "label": i["label"], "box": i["box"]} for i in grid["insets"]],
         "n": N, "enums": {"terrain": grid["enums"]["terrain"], "cover": COVER, "resource": RES}, "resourceRules": RES_RULES,
         "cols": cols}

# ------------------------------------------------------------------ lenses
_yo = rateH["under18"] - rateH["age65"]
_petanca = float((_yo[np.isfinite(_yo)] < 0).mean())
_merc = float((lidlKmH - mercKmH > 0).mean())
# round 3: the census years, the SEPE month («octubre de 2026», from the source name «... (2026-10)») and the municipalities
# without a published figure, for the two municipal lenses
_EDU_Y = (censo["fields"].get("eduHigher") or {}).get("year")
_P16_Y = (censo["fields"].get("pop1664") or {}).get("year")
_ym = re.search(r"\((\d{4})-(\d{2})\)", next((s["name"] for s in econ["sources"] if s.get("id") == "sepe_paro"), ""))
_SEPE_MES = (["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre",
              "diciembre"][int(_ym.group(2)) - 1] + " de " + _ym.group(1)) if _ym else str(econ["fields"]["unempReg"]["year"])
_SEPE_YM = f"{_ym.group(1)}-{_ym.group(2)}" if _ym else str(econ["fields"]["unempReg"]["year"])
_no_edu = sum(1 for c in CODES if MT[c].get("eduHigher") is None)
_no_ureg = sum(1 for c in CODES if MT[c].get("unempReg") is None)
LENSES = [
    {"key": "terreno", "label": "Terreno", "group": "base", "field": None, "scale": "cat", "palette": "terrain", "unit": "",
     "desc": "El mapa de toda la vida: relieve, uso del suelo (CORINE 2018), ríos y fronteras. Canarias, en su recuadro aparte, como en el mapa del tiempo de toda la vida.",
     "source": "AWS Terrain Tiles · CORINE Land Cover 2018 (IGN) · Natural Earth · es-atlas"},
    {"key": "elev", "label": "Altitud", "group": "serio", "field": "elev", "scale": "seq", "palette": "terrain", "unit": "m", "desc": "Altitud media del hexágono.", "source": "AWS Terrain Tiles (Terrarium)"},
    {"key": "dens", "label": "Densidad de población", "group": "serio", "field": "dens", "scale": "log", "palette": "magma", "unit": "hab/km²", "desc": "Habitantes por km² (padrón repartido por área municipal; superficie oficial de Wikidata).", "source": f"INE, Padrón {Y_PADRON} · Wikidata (superficie)"},
    {"key": "pop", "label": "Población", "group": "serio", "field": "pop", "scale": "log", "palette": "inferno", "unit": "hab", "desc": "Habitantes estimados en cada hexágono (municipios repartidos por área).", "source": f"INE, Padrón {Y_PADRON}"},
    {"key": "renta", "label": "Renta por persona", "group": "serio", "field": "income", "scale": "seq", "palette": "viridis", "unit": "€/persona", "desc": "Renta neta media por persona (media ponderada por población).", "source": "INE, Atlas de Distribución de Renta de los Hogares 2024"},
    {"key": "paro", "label": "Paro (EPA)", "group": "serio", "field": "unemp", "scale": "seq", "palette": "reds", "unit": "%", "desc": f"Tasa de paro, media anual {Y_EPA}, por provincia.", "source": "INE, Encuesta de Población Activa"},
    {"key": "paroRegistrado", "label": "Paro registrado", "group": "serio", "field": "unempRegPct", "scale": "seq", "palette": "heat", "unit": "parados por 100 hab. de 16-64",
     "desc": "Parados apuntados en las oficinas de empleo por cada 100 vecinos de 16 a 64 años, por municipio (media ponderada por esa población). No es la tasa de paro de la EPA: la EPA sale de una encuesta y divide entre los que trabajan o buscan trabajo; aquí solo cuentan los inscritos en el SEPE y se divide entre toda la gente en edad de trabajar, así que suele salir más bajo.",
     "source": f"SEPE, paro registrado por municipios ({_SEPE_MES}) · INE, Censo anual de población ({_P16_Y})"},
    {"key": "pib", "label": "PIB per cápita", "group": "serio", "field": "gdpPc", "scale": "seq", "palette": "amber", "unit": "€/hab", "desc": "Producto interior bruto por habitante de la provincia (2024).", "source": "INE, Contabilidad Regional de España"},
    {"key": "edad65", "label": "Envejecimiento (65+)", "group": "serio", "field": "age65", "scale": "seq", "palette": "purples", "unit": "%", "desc": "Porcentaje de población con 65 años o más.", "source": "INE ADRH 2024 (indicadores demográficos)"},
    {"key": "extranjeros", "label": "Población extranjera", "group": "serio", "field": "foreign", "scale": "seq", "palette": "cividis", "unit": "%", "desc": "Porcentaje de población con nacionalidad no española.", "source": "INE ADRH 2024"},
    {"key": "estudios", "label": "Estudios superiores", "group": "serio", "field": "tertiary", "scale": "seq", "palette": "blues", "unit": "%", "desc": "Población de 25-64 años con estudios superiores (ISCED 5-8).", "source": f"Eurostat edat_lfse_04 ({Y_TERT})"},
    {"key": "titulados", "label": "Titulados superiores", "group": "serio", "field": "eduHigher", "scale": "seq", "palette": "blues", "unit": "% de 15 años o más",
     "desc": "Porcentaje de vecinos de 15 años o más con estudios superiores terminados (universidad o FP de grado superior), por municipio (media ponderada por población). Donde abundan los abuelos sale más bajo: estudiaron cuando la universidad era cosa de pocos.",
     "source": f"INE, Censo anual de población {_EDU_Y}"},
    {"key": "vida", "label": "Esperanza de vida", "group": "serio", "field": "lifeExp", "scale": "seq", "palette": "greens", "unit": "años", "desc": f"Esperanza de vida al nacer por provincia ({Y_LIFE}).", "source": "INE, Indicadores Demográficos Básicos"},
    {"key": "lluvia", "label": "Precipitación anual", "group": "serio", "field": "precipYear", "scale": "seq", "palette": "blues_r", "unit": "mm/año", "desc": "Lluvia media anual 2015-2024, interpolada (4 celdas más próximas). La malla de 0,25° (unos 25 km) suaviza la lluvia de montaña: sierras muy lluviosas como Grazalema salen más secas de lo que son.", "source": "E-OBS v31.0e (ECA&D/C3S) · ERA5 vía Open-Meteo en islas"},
    {"key": "terremotos", "label": "Terremotos", "group": "serio", "field": "quakes", "scale": "log", "palette": "inferno", "unit": "sismos M\u00a0≥\u00a03", "desc": "Terremotos de magnitud ≥ 3 con epicentro en el hexágono desde 1980.", "source": "USGS ComCat + EMSC"},
    {"key": "incendios", "label": "Incendios forestales", "group": "serio", "field": "fireHa", "scale": "log", "palette": "heat", "unit": "ha quemadas", "desc": "Hectáreas quemadas 2016-2025 (incendios cartografiados por satélite, asignados por su centro). EFFIS solo cartografía incendios de cierto tamaño (unas 30 ha o más; algo menores en los últimos años): no es la estadística oficial completa.", "source": "EFFIS (Copernicus EMS)"},
    {"key": "siesta", "label": "Índice Siesta", "group": "meme", "field": "tmaxJul", "scale": "seq", "palette": "heat", "unit": "°C", "desc": "Máxima media de julio. Por encima de 35 °C la siesta deja de ser opcional.", "source": "E-OBS v31.0e · ERA5 (2015-2024)"},
    {"key": "chicharra", "label": "Días de chicharra", "group": "meme", "field": "hotDays", "scale": "seq", "palette": "reds", "unit": "días/año", "desc": "Días al año con máxima ≥ 35 °C... aproximadamente los días que canta la chicharra.", "source": "E-OBS v31.0e · ERA5 (2015-2024)"},
    {"key": "sol", "label": "Vitamina D", "group": "meme", "field": "sunHours", "scale": "seq", "palette": "amber", "unit": "h de sol/año",
     "desc": "Horas de sol al año. Pasadas las 3.000, el moreno es estructural; por debajo de 2.000, la abuela saca el paraguas por si acaso. " + ("ERA5 calibrado con las estaciones de AEMET" if SUN_OM else "Nubosidad vista desde satélite (celdas de unos 100 km) calibrada con las estaciones de AEMET" if SUN_PW else "Interpolado entre las estaciones de AEMET que miden el sol") + ": los valles, las nieblas locales y los extremos se suavizan.",
     "source": "Open-Meteo (ERA5, 2023) calibrado con normales AEMET 1991-2020" if SUN_OM else "NASA POWER (CERES) calibrado con normales AEMET 1991-2020" if SUN_PW else "AEMET OpenData, normales climatológicas 1991-2020"},
    {"key": "abrigate", "label": "¡Abrígate!", "group": "meme", "field": "tminJan", "scale": "seq", "palette": "blues_r", "unit": "°C", "desc": "Mínima media de enero. Cuanto más escarcha (más claro), más razón tiene la abuela.", "source": "E-OBS v31.0e · ERA5 (2015-2024)"},
    {"key": "bares", "label": "Bares por 10.000 hab", "group": "meme", "field": "barsPer10k", "scale": "log", "palette": "amber", "unit": "bares/10.000 hab", "desc": "Bares mapeados en OSM por cada 10.000 habitantes (en hexágonos casi vacíos se usa la vecindad). OSM se queda corto: es un mínimo.", "source": f"© OpenStreetMap contributors · INE Padrón {Y_PADRON}"},
    {"key": "barIglesia", "label": "Ratio Bar/Iglesia", "group": "meme", "field": "barChurch", "scale": "log", "palette": "puor", "unit": "bares por templo", "desc": "Bares por cada iglesia o ermita. Por debajo de 1 gana el campanario.", "source": "© OpenStreetMap contributors"},
    {"key": "rotondas", "label": "Rotondismo", "group": "meme", "field": "roundabouts100", "scale": "log", "palette": "spectral", "unit": "rotondas/100 km²", "desc": "Rotondas por cada 100 km² (tramos OSM fusionados a < 60 m).", "source": "© OpenStreetMap contributors"},
    {"key": "mercadona", "label": "Distancia al Mercadona", "group": "meme", "field": "mercadonaKm", "scale": "seq", "palette": "viridis", "unit": "km", "desc": "Distancia en línea recta desde el centro del hexágono al Mercadona más cercano.", "source": "© OpenStreetMap contributors"},
    {"key": "vaciada", "label": "España Vaciada", "group": "meme", "field": "popChange", "scale": "div", "palette": "brbg", "unit": "% desde 2001", "center": 0, "desc": f"Variación de población 2001-{Y_PADRON}. Marrón: se vacía; verde: crece.", "source": "INE, Cifras oficiales de población"},
    {"key": "guirimetro", "label": "Guirímetro", "group": "meme", "field": "guiri", "scale": "log", "palette": "magma", "unit": "noches guiri/hab", "desc": f"Pernoctaciones de no residentes en hoteles y apartamentos turísticos por habitante de la provincia ({Y_TOUR}).", "source": f"INE, EOH y EOAP {Y_TOUR}"},
    {"key": "molinos", "label": "Molinos de Don Quijote", "group": "meme", "field": "windTurbines", "scale": "log", "palette": "greens", "unit": "aerogeneradores", "desc": "Aerogeneradores en el hexágono. ¿Gigantes? No, Sancho: molinos.", "source": "© OpenStreetMap contributors"},
    {"key": "castillos", "label": "Castillos por hexágono", "group": "meme", "field": "castles", "scale": "log", "palette": "amber", "unit": "castillos", "desc": "Castillos, torres y fortalezas mapeados. Castilla no se llama así por casualidad.", "source": "© OpenStreetMap contributors"},
    {"key": "fe", "label": "Fe (templos por 10.000 hab)", "group": "meme", "field": "churchesPer10k", "scale": "log", "palette": "purples", "unit": "templos/10.000 hab", "desc": "Iglesias y ermitas mapeadas en OSM por cada 10.000 habitantes.", "source": f"© OpenStreetMap contributors · INE Padrón {Y_PADRON}"},
    {"key": "desigualdad", "label": "Desigualdad (Gini)", "group": "serio", "field": "gini", "scale": "seq", "palette": "reds", "unit": "Gini (0-100)",
     "desc": "Índice de Gini de la renta por persona: 0 si todos ganan lo mismo, 100 si uno se lo lleva todo. Es la media de los Gini municipales ponderada por población, no el Gini del hexágono entero. El INE no lo publica en los municipios más pequeños: el hexágono usa los vecinos que sí tienen dato.",
     "source": "INE, Atlas de Distribución de Renta de los Hogares 2024"},
    {"key": "edadMedia", "label": "Edad media", "group": "serio", "field": "ageMean", "scale": "seq", "palette": "cividis", "unit": "años",
     "desc": "Edad media de los vecinos (media ponderada por población). Pasados los 50, el plan del sábado es el bingo.", "source": "INE ADRH 2024 (indicadores demográficos)"},
    {"key": "maternidad", "label": "Maternidad tardía", "group": "serio", "field": "motherAge", "scale": "seq", "palette": "purples", "unit": "años",
     "desc": "Edad media de la madre al tener un hijo (todos los partos, no solo el primero), por provincia. Primero el máster, luego la hipoteca y luego, si eso, el bebé.", "source": "INE, Indicadores Demográficos Básicos"},
    {"key": "boom", "label": "Boom post-pandemia", "group": "meme", "field": "popChange21", "scale": "div", "palette": "brbg", "unit": "% desde 2021", "center": 0,
     "desc": f"Variación de población 2021-{Y_PADRON} (padrón a 1 de enero). Los que huyeron de Madrid con el teletrabajo salen aquí, pero el grueso es la inmigración: en España mueren más personas de las que nacen desde 2015. Marrón: se vacía; verde: crece.",
     "source": f"INE, Cifras oficiales de población (Padrón 2021 y {Y_PADRON})"},
    {"key": "cantera", "label": "Cantera vs Petanca", "group": "meme", "field": "youthVsOld", "scale": "div", "palette": "piyg", "unit": "puntos (% <18 − % 65+)", "center": 0,
     "desc": f"Porcentaje de menores de 18 menos porcentaje de 65 o más. Verde: gana la cantera; rosa: gana la petanca. Spoiler: gana la petanca en el {fmt(_petanca * 100)} % de los hexágonos.", "source": "INE ADRH 2024 (indicadores demográficos)"},
    {"key": "heladas", "label": "Días de helada", "group": "meme", "field": "frostDays", "scale": "seq", "palette": "blues_r", "unit": "días/año",
     "desc": "Días al año con mínima bajo 0 °C, interpolados (4 celdas más próximas). La abuela ya lo decía: abrígate en Teruel.", "source": "E-OBS v31.0e · ERA5 (2015-2024)"},
    {"key": "mili", "label": "La Mili", "group": "meme", "field": "military", "scale": "log", "palette": "greens", "unit": "zonas militares",
     "desc": "Zonas e instalaciones militares mapeadas en OSM (terreno militar, cuarteles, bases, aeródromos y campos de tiro; también algún búnker). La mili dejó de ser obligatoria en 2001; los cuarteles se quedaron.", "source": "© OpenStreetMap contributors"},
    {"key": "solterometro", "label": "Solterómetro", "group": "meme", "field": "hhSingle", "scale": "seq", "palette": "magma", "unit": "% de hogares",
     "desc": "Porcentaje de hogares de una sola persona (media ponderada por número de hogares). Ojo: cuenta viudas, estudiantes y divorciados, no solo solteros de oro.", "source": "INE ADRH 2024 (indicadores demográficos)"},
    {"key": "mercaLidl", "label": "Mercadona vs Lidl", "group": "meme", "field": "lidlVsMercKm", "scale": "div", "palette": "brbg", "unit": "km (Lidl − Mercadona)", "center": 0,
     "desc": f"Kilómetros al Lidl más cercano menos kilómetros al Mercadona más cercano, en línea recta. Verde: el Mercadona pilla más cerca; marrón: gana el Lidl. El Mercadona gana en el {fmt(_merc * 100)} % de los hexágonos. OSM tiene mapeados {fmtk(len(OSMP['mercadona']))} Mercadona y {fmtk(len(OSMP['lidl']))} Lidl.",
     "source": "© OpenStreetMap contributors"},
]
# legend arrow: up = more is better, down = more is worse (según tu cuñado), None = it depends / no verdict
BETTER = {"renta": "up", "paro": "down", "pib": "up", "estudios": "up", "vida": "up", "terremotos": "down", "incendios": "down",
          "chicharra": "down", "sol": "up", "bares": "up", "rotondas": "down", "mercadona": "down", "vaciada": "up", "castillos": "up",
          "desigualdad": "down", "boom": "up", "heladas": "down", "titulados": "up", "paroRegistrado": "down"}
for l in LENSES:
    l["better"] = BETTER.get(l["key"])
# level = the finest geography the figure really has: "hex" (computed per hexagon, from points or a climate grid), "muni"
# (municipal figures spread over the hexagons by area), "prov" / "ccaa" (one value per province / community, painted on
# all of it; checked below). year = the data year, or "AAAA-AAAA" for a period. note = the caveat, apart from desc.
CLIM_P = "2015-2024"
_no_income = sum(1 for c in CODES if MT[c].get("incomePerson") is None)
_clim_note = "Media 2015-2024 interpolada entre las 4 celdas más próximas de una malla de unos 25 km: los microclimas se suavizan."
LENS_INFO = {  # key: (level, year, icon, note)
    "terreno": ("hex", None, "🗺️", "El relieve sale de la altitud media y el desnivel de cada hexágono (píxel de unos 240 m); la cubierta es la clase CORINE mayoritaria, así que la segunda queda oculta."),
    "elev": ("hex", grid["sources"][1]["year"], "⛰️", "Media de 61 muestras por hexágono: cumbres y fondos de valle se suavizan."),
    "dens": ("muni", socio["fields"]["pop"]["year"], "🏙️", "El padrón de cada municipio se reparte entre sus hexágonos por superficie, no por dónde vive la gente."),
    "pop": ("muni", socio["fields"]["pop"]["year"], "👥", "Estimación: el padrón de cada municipio se reparte entre sus hexágonos por superficie, no por dónde vive la gente."),
    "renta": ("muni", socio["fields"]["incomePerson"]["year"], "💶", f"El INE no publica la renta de {fmt(_no_income)} municipios muy pequeños (secreto estadístico): cada hexágono promedia solo los municipios que sí la tienen."),
    "paro": ("prov", socio["fields"]["unemp"]["year"], "📉", "Encuesta con dato por provincia: el dato municipal, con otra medida, está en la "
             "lente «Paro registrado». Toda la provincia se pinta igual."),
    "paroRegistrado": ("muni", econ["fields"]["unempReg"]["year"], "📋",
                       f"Paro registrado de {_SEPE_MES} (SEPE) entre la población a 1 de enero de {_P16_Y} (INE, Censo anual de población). "
                       f"El SEPE no publica la cifra de los municipios con entre 1 y 4 parados ({fmtk(_no_ureg)} municipios sin dato): cada hexágono promedia solo los que tienen dato."),
    "pib": ("prov", econ["fields"]["gdpPc"]["year"], "💰", "Dato por provincia: toda la provincia se pinta igual."),
    "edad65": ("muni", socio["fields"]["age65"]["year"], "👴", None),
    "extranjeros": ("muni", socio["fields"]["foreign"]["year"], "🌍", None),
    "estudios": ("ccaa", socio["fields"]["tertiary"]["year"], "🎓", "Solo hay dato por comunidad autónoma: el dato municipal, con otra medida, "
                 "está en la lente «Titulados superiores». Toda la comunidad se pinta igual. Ceuta y Melilla tienen muestra pequeña y saltan mucho de un año a otro."),
    "titulados": ("muni", _EDU_Y, "📜",
                  "No es la lente «Estudios superiores» (de 25 a 64 años y solo por comunidad): esta cuenta a todos desde los 15 años, también a los que "
                  f"aún van al instituto. El INE no publica el dato de {fmtk(_no_edu)} municipios muy pequeños (secreto estadístico): cada hexágono promedia solo los que lo tienen."),
    "vida": ("prov", socio["fields"]["lifeExp"]["year"], "⏳", "Dato por provincia: toda la provincia se pinta igual."),
    "lluvia": ("hex", CLIM_P, "🌧️", "La malla de 0,25° (unos 25 km) suaviza la lluvia de montaña: sierras muy lluviosas como Grazalema salen más secas de lo que son."),
    "terremotos": ("hex", "1980-" + str(clim["sources"][3]["year"]), "🌋", "USGS casi no lista los sismos de magnitud 3 a 4 en la Península desde hacia 2010: los completa EMSC, que recoge las localizaciones del IGN."),
    "incendios": ("hex", "2016-2025", "🔥", "EFFIS solo cartografía incendios de cierto tamaño (unas 30 ha o más; algo menores en los últimos años): no es la estadística oficial completa, y 2025 puede ser provisional."),
    "siesta": ("hex", CLIM_P, "😴", _clim_note),
    "chicharra": ("hex", CLIM_P, "🦗", _clim_note),
    "sol": ("hex", "1991-2020", "😎", ("ERA5 calibrado con las estaciones de AEMET" if SUN_OM else "Nubosidad vista desde satélite (celdas de unos 100 km) calibrada con las estaciones de AEMET" if SUN_PW else "Interpolado entre las estaciones de AEMET que miden el sol") + ": los valles, las nieblas locales y los extremos se suavizan."),
    "abrigate": ("hex", CLIM_P, "🧣", _clim_note),
    "bares": ("hex", OSM_YEAR, "🍺", "OSM se queda corto: es un mínimo de lo mapeado, no un censo. Un hexágono de menos de 300 habitantes suma también los de alrededor."),
    "barIglesia": ("hex", OSM_YEAR, "🍻", "Recuentos de OSM, mínimos de lo mapeado; un hexágono con menos de tres bares e iglesias, o sin iglesia, suma también los de alrededor."),
    "rotondas": ("hex", OSM_YEAR, "🔄", "Rotondas de OSM con los tramos fusionados a menos de 60 m: un mínimo de lo mapeado."),
    "mercadona": ("hex", OSM_YEAR, "🛒", "Distancia en línea recta, no por carretera, a las tiendas mapeadas en OSM."),
    "vaciada": ("muni", "2001-" + str(socio["fields"]["pop"]["year"]), "🏚️", "Los municipios creados después de 2001 no tienen dato de partida."),
    "guirimetro": ("prov", econ["fields"]["hotelNights"]["year"], "🧳", "Dato por provincia: toda la provincia se pinta igual. Cuenta hoteles y apartamentos turísticos, no otros alojamientos."),
    "molinos": ("hex", OSM_YEAR, "🌬️", "Aerogeneradores mapeados en OSM: un mínimo de lo que hay."),
    "castillos": ("hex", OSM_YEAR, "🏰", "Castillos, torres y fortalezas de OSM; se quitan los palacios y casas señoriales que OSM también llama castillo."),
    "fe": ("hex", OSM_YEAR, "⛪", "Templos mapeados en OSM, un mínimo; un hexágono de menos de 300 habitantes suma también los de alrededor."),
    "desigualdad": ("muni", socio["fields"]["gini"]["year"], "⚖️", "Es la media de los Gini municipales ponderada por población, no el Gini del hexágono entero; el INE no lo publica en los municipios más pequeños."),
    "edadMedia": ("muni", socio["fields"]["ageMean"]["year"], "🎂", None),
    "maternidad": ("prov", socio["fields"]["motherAge"]["year"], "🍼", "Dato por provincia: toda la provincia se pinta igual."),
    "boom": ("muni", "2021-" + str(socio["fields"]["pop"]["year"]), "🏡", "No es solo teletrabajo: el grueso del crecimiento es la inmigración."),
    "cantera": ("muni", socio["fields"]["under18"]["year"], "⚽", None),
    "heladas": ("hex", CLIM_P, "❄️", _clim_note),
    "mili": ("hex", OSM_YEAR, "🪖", "Zonas militares mapeadas en OSM (también algún búnker): un mínimo, no un inventario oficial."),
    "solterometro": ("muni", socio["fields"]["hhSingle"]["year"], "🧍", "Cuenta viudas, estudiantes y divorciados, no solo solteros de oro."),
    "mercaLidl": ("hex", OSM_YEAR, "🥊", "Distancias en línea recta a las tiendas mapeadas en OSM."),
}
_YEAR = re.compile(r"\b(?:1[89]|20)\d\d\b")


def with_year(src, year):
    """a source with no year gets one: an OpenStreetMap part gets the OSM query year, and a source with no year at all gets
    `year` on its last part (parts split by « · » or « + »): «INE, Encuesta de Población Activa» -> «… Activa (2025)»"""
    if not src:
        return src
    add = lambda p, y: p[:-1] + f", {y})" if p.endswith(")") else p + f" ({y})"  # noqa: E731
    parts = re.split(r"( · | \+ )", src)
    for i in range(0, len(parts), 2):
        if ("OpenStreetMap" in parts[i] or parts[i] == "OSM") and not _YEAR.search(parts[i]):
            parts[i] = add(parts[i], OSM_YEAR)
    if year is not None and not any(_YEAR.search(p) for p in parts[::2]):
        parts[-1] = add(parts[-1], year)
    return "".join(parts)


for l in LENSES:
    lv, yr, icon, note = LENS_INFO[l["key"]]
    l.update({"level": lv, "year": yr, "note": note, "icon": icon})
    if l["key"] == "barIglesia":
        l["center"] = 1  # a ratio: 1 bar per church is the neutral middle of its diverging palette
    if l["field"]:
        l["source"] = with_year(l["source"], yr)
DROPPED_LENSES = [] if SUN else ["Horas de sol: sin out/sun.json (calibrate_sun.py) no hay horas de sol nacionales."]
for l in LENSES:
    if l["field"] and l["field"] not in cols:
        log("lens without column DROPPED:", l["key"])
        DROPPED_LENSES.append(l["key"])
LENSES = [l for l in LENSES if not l["field"] or l["field"] in cols]
for l in LENSES:
    if l["field"]:
        v = [x for x in cols[l["field"]] if x is not None]
        if len(v) < 50:
            log("lens with too few values:", l["key"], len(v))

# ------------------------------------------------------------------ advisors
PCODES = sorted(PROVN)


def provcap(p):
    for c in CAPS_PROV:
        if MUN[c]["prov"] == p:
            return c
    return None


PROVT = {p: {} for p in PCODES}
for p in PCODES:
    PROVT[p].update({k: v for k, v in (SP.get(p) or {}).items() if isinstance(v, (int, float))})
    PROVT[p].update({k: v for k, v in (EP.get(p) or {}).items() if isinstance(v, (int, float)) and k not in PROVT[p]})
    PROVT[p]["pop"] = PROVPOP.get(p)
    rd = (EC.get(SP.get(p, {}).get("ccaa") or "") or {}).get("rd_pct_gdp")
    if rd is not None:
        PROVT[p]["rd_pct_gdp"] = rd
pa = defaultdict(float)
psum = defaultdict(lambda: defaultdict(float))
for c in CODES:
    p = MUN[c]["prov"]
    t = MT[c]
    if t.get("area"):
        pa[p] += t["area"]
    for k in ("bars", "churches", "cathedrals", "monasteries", "castles", "museums", "universities", "roundabouts", "mercadona",
              "windTurbines", "military", "beaches", "mines", "bic", "fireHa", "fiestas", "bullrings"):
        psum[p][k] += t.get(k) or 0
    if t.get("pop2001") and t.get("pop"):
        psum[p]["_p01"] += t["pop2001"]
        psum[p]["_p25"] += t["pop"]
    if t.get("pop2021") and t.get("pop"):
        psum[p]["_p21"] += t["pop2021"]
        psum[p]["_p25c"] += t["pop"]
# province climate: area-weighted mean of its hexes
hp = defaultdict(list)
for i in range(N):
    hp[HPROV[i]].append(i)
for p in PCODES:
    t = PROVT[p]
    t["area"] = pa[p]
    if t.get("pop") and pa[p]:
        t["dens"] = t["pop"] / pa[p]
    for k, v in psum[p].items():
        if not k.startswith("_"):
            t[k] = v
    if psum[p]["_p01"]:
        t["popChange"] = (psum[p]["_p25"] / psum[p]["_p01"] - 1) * 100
    if psum[p]["_p21"]:
        t["popChange21"] = (psum[p]["_p25c"] / psum[p]["_p21"] - 1) * 100
    if t.get("pop"):
        t["barsPer10k"] = t["bars"] / t["pop"] * 1e4
        t["churchesPer10k"] = t["churches"] / t["pop"] * 1e4
        t["roundaboutsPer10k"] = t["roundabouts"] / t["pop"] * 1e4
        t["guiri"] = GUIRI_P.get(p)
        t["universitiesPer100k"] = t["universities"] / t["pop"] * 1e5
        t["museumsPer100k"] = t["museums"] / t["pop"] * 1e5
    if t.get("churches"):
        t["barChurch"] = t["bars"] / t["churches"]
    if pa[p]:
        t["castlesPer1000km2"] = t["castles"] / pa[p] * 1000
        t["windPer1000km2"] = t["windTurbines"] / pa[p] * 1000
        t["roundabouts100"] = t["roundabouts"] / pa[p] * 100
    ids = hp.get(p, [])
    for f in CLIM:
        if ids:
            t[f] = float(np.mean(CLIM[f][ids]))
    if ids:
        t["elev"] = float(np.mean([G["elev"][i] for i in ids]))
        t["mercadonaKm"] = float(np.mean(mercKmH[ids]))
        t["quakes"] = float(quakesH[ids].sum())


def ptop(field, hi=True, n=1, filt=None):
    vals = [(p, PROVT[p][field]) for p in PCODES if PROVT[p].get(field) is not None and (filt is None or filt(p))]
    vals.sort(key=lambda t: -t[1] if hi else t[1])
    return vals[:n]


def ctop(field, hi=True, n=1, minpop=0, pool=None):
    pool = pool or city_codes
    vals = [(c, MT[c][field]) for c in pool if MT[c].get(field) is not None and (mpop(c) or 0) >= minpop]
    vals.sort(key=lambda t: -t[1] if hi else t[1])
    return vals[:n]


def mtop(field, hi=True, n=1, minpop=0):
    vals = [(c, MT[c][field]) for c in CODES if MT[c].get(field) is not None and (mpop(c) or 0) >= minpop]
    vals.sort(key=lambda t: -t[1] if hi else t[1])
    return vals[:n]


def item(text, hex=None, city=None):
    return {"text": text, "hex": None if hex is None else int(hex), "city": city}


def pitem(text, p, prov=None):
    """province fact linked to its capital; prov= also tags the item with the province it is about"""
    c = provcap(p)
    it_ = item(text, city=c, hex=cityHex.get(c))
    if prov:
        it_["prov"] = prov
    return it_


def citem(text, c):
    if c in cityHex:
        return item(text, city=c, hex=cityHex[c])
    return item(text, hex=MAINHEX.get(c))


PN = lambda p: PROVN.get(p, p)  # noqa: E731
CN = lambda c: MUN[c]["name"]  # noqa: E731
ADV = []
nat = ENAT
# Ministra de Economía
it = []
p, v = ptop("gdpPc")[0]
it.append(pitem(f"{PN(p)} lidera el PIB por habitante: {fmt(v)} € (media de España: {fmt(nat.get('gdpPc'))} €, INE 2024).", p, prov=p))
p, v = ptop("gdpPc", hi=False)[0]
it.append(pitem(f"En el otro extremo, {PN(p)}: {fmt(v)} € por habitante.", p, prov=p))
mad = PROVT["28"]["gdp"] / nat["gdp"] * 100 if nat.get("gdp") else None
if mad:
    it.append(pitem(f"La provincia de Madrid genera el {fmt(mad, 1)} % del PIB español ({fmt(PROVT['28']['gdp'] / 1000)} mil M€) con el {fmt(PROVPOP['28'] / SPAIN_POP * 100, 1)} % de la población.", "28", prov="28"))
p, v = ptop("unemp", hi=False)[0]
p2, v2 = ptop("unemp")[0]
it.append(pitem(f"Paro EPA {Y_EPA}: del {fmt(v, 1)} % de {PN(p)} al {fmt(v2, 1)} % de {PN(p2)}.", p2))
c, v = ctop("incomePerson")[0]
it.append(citem(f"La ciudad con más renta por persona es {CN(c)}: {fmt(v)} € netos al año (INE ADRH 2024).", c))
p, v = ptop("gvaPerWorker")[0]
it.append(pitem(f"Productividad récord en {PN(p)}: {fmt(v)} € de VAB por ocupado (Eurostat 2023).", p, prov=p))
ADV.append({"key": "economia", "name": "Ministra de Economía", "role": "Oro, PIB y paro", "avatar": "👩‍💼",
            "quote": "Los números no mienten; los que los interpretan, a veces", "items": it})

# El Cuñado: Spearman across provinces
CF = {"barsPer10k": ("bares por habitante", "bares"), "churchesPer10k": ("iglesias por habitante", "iglesias"),
      "age65": ("mayores de 65", "abuelos"), "tmaxJul": ("calor en julio", "calor"), "unemp": ("paro", "paro"),
      "incomePerson": ("renta por persona", "renta"), "roundaboutsPer10k": ("rotondas por habitante", "rotondas"),
      "mercadonaKm": ("distancia al Mercadona", "Mercadona lejos"), "castlesPer1000km2": ("castillos por km²", "castillos"),
      "lifeExp": ("esperanza de vida", "longevidad"), "birthRate": ("natalidad", "bebés"), "foreign": ("población extranjera", "extranjeros"),
      "tertiary": ("estudios superiores", "títulos"), "popChange": ("crecimiento desde 2001", "crecimiento"),
      "precipYear": ("lluvia", "lluvia"), "guiri": ("pernoctaciones guiri por habitante", "guiris"),
      "windPer1000km2": ("aerogeneradores por km²", "molinos"), "gdpPc": ("PIB per cápita", "PIB"), "elev": ("altitud", "altitud")}
OBVIOUS = {frozenset(x) for x in [("incomePerson", "gdpPc"), ("incomePerson", "unemp"), ("age65", "popChange"), ("age65", "birthRate"),
                                    ("tmaxJul", "precipYear"), ("tertiary", "incomePerson"), ("foreign", "popChange"), ("gdpPc", "unemp"),
                                    ("gdpPc", "tertiary"), ("barsPer10k", "churchesPer10k"), ("tmaxJul", "elev"), ("birthRate", "popChange"),
                                    ("tertiary", "unemp"), ("age65", "foreign"), ("birthRate", "foreign")]}
pairs = []
# fields published only per comunidad autónoma (17 values copied to every province) would fake a 50-province sample
CCAA_LEVEL = {k for k, d in list(socio["fields"].items()) + list(econ["fields"].items()) if d.get("level") == "ccaa"}
ks = [k for k in CF if k not in CCAA_LEVEL]
log("cuñado: ccaa-level fields left out:", sorted(set(CF) & CCAA_LEVEL))
P_NO_CM = [p for p in PCODES if p not in ("51", "52")]
for a in range(len(ks)):
    for b in range(a + 1, len(ks)):
        if frozenset((ks[a], ks[b])) in OBVIOUS:
            continue
        r, n = spearman([PROVT[p].get(ks[a], np.nan) if PROVT[p].get(ks[a]) is not None else np.nan for p in P_NO_CM],
                        [PROVT[p].get(ks[b], np.nan) if PROVT[p].get(ks[b]) is not None else np.nan for p in P_NO_CM])
        if r is not None:
            pairs.append((abs(r), r, n, ks[a], ks[b]))
pairs.sort(reverse=True)
it = []
used = Counter()
CUNADO_OPEN = ["Esto lo sabe todo el mundo:", "Te lo digo yo:", "Que no te engañen:", "Lo he leído en un grupo de WhatsApp, pero es verdad:", "Apúntatelo:"]
for _, r, n, a, b in pairs:
    if used[a] >= 2 or used[b] >= 2:
        continue
    used[a] += 1
    used[b] += 1
    rel = "más" if r > 0 else "menos"
    # about 50 provinces at once: no single place to fly to
    it.append(item(f"{CUNADO_OPEN[len(it) % len(CUNADO_OPEN)]} donde hay más {CF[a][0]}, hay {rel} {CF[b][0]} "
                   f"(Spearman ρ = {fmt(r, 2)}, {n} provincias). Correlación no es causalidad, pero díselo tú."))
    it[-1].update({"x": a, "y": b, "rho": rnd(r, 2), "n": n})  # explorer_provs keys; rho over the provinces without Ceuta and Melilla
    if len(it) >= 6:
        break
ADV.append({"key": "cunado", "name": "El Cuñado", "role": "Asesor de todo", "avatar": "🧔",
            "quote": "Esto lo arreglaba yo en dos tardes, pero no me dejan", "items": it})
log("cuñado pairs:", [(a, b, round(r, 2)) for _, r, _, a, b in pairs[:8]])

# La Abuela
it = []
c, v = ctop("tminJan", hi=False)[0]
it.append(citem(f"¡Abrígate! En {CN(c)} la mínima media de enero es de {fmt(v, 1)} °C. Llévate la rebeca.", c))
c, v = ctop("tmaxJul")[0]
it.append(citem(f"En {CN(c)} julio llega a {fmt(v, 1)} °C de máxima media. Ni se te ocurra salir a las cuatro.", c))
c, v = ctop("hotDays")[0]
it.append(citem(f"{CN(c)} suma {fmt(v)} días al año por encima de 35 °C. Bebe agua, hijo.", c))
c, v = ctop("frostDays")[0]
it.append(citem(f"{CN(c)} tiene {fmt(v)} días de helada al año. Ponte la camiseta interior.", c))
h = int(np.nanargmax(CLIM["precipYear"]))
it.append(item(f"Donde más llueve es por {G['muniName'][h]} ({PN(HPROV[h])}): {fmt(CLIM['precipYear'][h])} mm al año. Paraguas en el bolso, siempre.", hex=h))
h = int(np.nanargmin(CLIM["tminJan"]))
it.append(item(f"El hexágono más gélido es {G['muniName'][h]} ({PN(HPROV[h])}): {fmt(CLIM['tminJan'][h], 1)} °C de mínima en enero. ¿Has comido?", hex=h))
ADV.append({"key": "abuela", "name": "La Abuela", "role": "Ministra de Abrigos y Clima", "avatar": "👵",
            "quote": "¡Abrígate, que refresca!", "items": it})

# Guía de Guiris
it = []
p, v = ptop("hotelNights")[0]
it.append(pitem(f"{PN(p)} encabeza las pernoctaciones hoteleras: {fmtM(v)} noches en {Y_TOUR} (INE EOH).", p, prov=p))
p, v = ptop("hotelForeignSh", filt=lambda p: (PROVT[p].get("hotelNights") or 0) > 1e6)[0]
it.append(pitem(f"En {PN(p)} el {fmt(v * 100, 0)} % de las noches de hotel son de no residentes. Guirilandia oficial.", p, prov=p))
pool = [c for c in CODES if MT[c].get("touristNightsPc") is not None and (mpop(c) or 0) >= 5000]
c, v = sorted(((c, MT[c]["touristNightsPc"]) for c in pool), key=lambda t: -t[1])[0]
it.append(citem(f"{CN(c)} recibe {fmt(v, 0)} pernoctaciones turísticas por habitante al año. Más maletas que vecinos.", c))
p, v = ptop("beaches")[0]
it.append(pitem(f"{PN(p)} tiene {fmt(v)} playas con nombre en OSM, la provincia más playera del mapa.", p, prov=p))
tv = max((t for t in tv_items if t[3]), key=lambda t: t[3])
h = int(PHEX["cult:topVisited"][tv_items.index(tv)])
h = next((w["hex"] for w in WONDERS if w["id"] == cur_id("topVisited", tv)), h)  # its wonder's hex (moved off a taken hex)
it.append(item(f"El monumento más visitado con cifra oficial: {tv[2]}, {fmtM(tv[3])} visitantes ({tv[4]}).", hex=h))
gs = sum(GUIRI_P.get(p, 0) * PROVPOP.get(p, 0) for p in PCODES)
it.append(item(f"En total, {fmtM(gs)} noches de no residentes en hoteles y apartamentos turísticos en {Y_TOUR}: {fmt(gs / SPAIN_POP, 1)} por habitante."))
ADV.append({"key": "guiris", "name": "Guía de Guiris", "role": "Turismo y chanclas con calcetines", "avatar": "🧳",
            "quote": "Sangría, paella y flamenco: el pack completo, señores", "items": it})

# El Párroco
it = []
tc = int(sum(cnt["churches"]))
it.append(item(f"España tiene al menos {fmt(len(OSMP['churches']))} iglesias y ermitas mapeadas en OSM: una por cada {fmt(SPAIN_POP / len(OSMP['churches']))} habitantes."))
p, v = ptop("churchesPer10k")[0]
it.append(pitem(f"La provincia más devota es {PN(p)}: {fmt(v, 1)} templos en OSM por cada 10.000 habitantes.", p, prov=p))
it.append(item(f"Catedrales y concatedrales en OSM: {fmt(len(OSMP['cathedrals']))}. Monasterios: {fmt(len(OSMP['monasteries']))}."))
c, v = mtop("churches")[0]
it.append(citem(f"El municipio con más templos mapeados en OSM es {CN(c)}, con {fmt(v)}.", c))
h = int(np.argmax(cnt["churches"]))
it.append(item(f"El hexágono más santo es el de {G['muniName'][h]}: {fmt(cnt['churches'][h])} templos en OSM en 87 km².", hex=h))
ADV.append({"key": "parroco", "name": "El Párroco", "role": "Ministro de Fe", "avatar": "⛪",
            "quote": "Donde hay un campanario, hay un pueblo. Y un bar enfrente", "items": it})

# El Camarero
it = []
nb, nc = len(OSMP["bars"]), len(OSMP["churches"])
it.append(item(f"OSM cuenta {fmt(nb)} bares en España (un mínimo: muchos no están mapeados). Ratio nacional bar/iglesia: {fmt(nb / nc, 2)}."))
c, v = ctop("barsPer10k", minpop=20000)[0]
it.append(citem(f"La ciudad más tapeadora es {CN(c)}: {fmt(v, 1)} bares en OSM por cada 10.000 habitantes.", c))
c, v = ctop("bars")[0]
it.append(citem(f"En número absoluto gana {CN(c)}: {fmt(v)} bares mapeados. Ponme otra.", c))
lo = [p for p in PCODES if (PROVT[p].get("barChurch") or 9) < 1]
if lo:
    p = min(lo, key=lambda p: PROVT[p]["barChurch"])
    it.append(pitem(f"En {len(lo)} provincias hay más iglesias que bares en OSM. La que más: {PN(p)} ({fmt(PROVT[p]['barChurch'], 2)} bares por templo).", p, prov=p))
p, v = ptop("barChurch")[0]
it.append(pitem(f"Y donde el bar arrasa: {PN(p)}, con {fmt(v, 1)} bares por cada iglesia (OSM).", p))
it.append(item(f"Para acompañar: {fmt(len(OSMP['restaurants']))} restaurantes y {fmt(len(OSMP['cafes']))} cafeterías en OSM."))
ADV.append({"key": "camarero", "name": "El Camarero", "role": "Ministro de Alegría", "avatar": "🍺",
            "quote": "¿Qué le pongo? ¿Una caña y una de bravas?", "items": it})

# Asesora de Ciencia
it = []
it.append(item(f"OSM registra {fmt(len(OSMP['universities']))} universidades, facultades y campus en España."))
ccv = sorted(((k, v["rd_pct_gdp"]) for k, v in EC.items() if v.get("rd_pct_gdp") is not None), key=lambda t: -t[1])
if ccv:
    k1, v1 = ccv[0]
    k2, v2 = ccv[-1]
    cap1 = next((c for c in CAPS_CCAA if MUN[c]["ccaa"] == k1), None)
    if cap1:
        it.append(citem(f"{CCAAN.get(k1)} invierte el {fmt(v1, 2)} % de su PIB en I+D; {CCAAN.get(k2)}, el {fmt(v2, 2)} %. España: {fmt(nat.get('rd_pct_gdp'), 2)} % (Eurostat 2024).", cap1))
        it[-1]["prov"] = MUN[cap1]["prov"]
    else:
        it.append(item("I+D"))
tt = sorted(((k, v["tertiary"]) for k, v in SC.items() if v.get("tertiary") is not None), key=lambda t: -t[1])
if tt:
    it.append(item(f"Estudios superiores (25-64 años): del {fmt(tt[0][1], 1)} % en {CCAAN.get(tt[0][0])} al {fmt(tt[-1][1], 1)} % en {CCAAN.get(tt[-1][0])} (Eurostat {Y_TERT})."))
c, v = ctop("universities")[0]
it.append(citem(f"La ciudad con más sedes universitarias en OSM es {CN(c)}: {fmt(v)}.", c))
p, v = ptop("universitiesPer100k", filt=lambda p: (PROVPOP.get(p) or 0) > 100000)[0]
it.append(pitem(f"Por habitante destaca {PN(p)}: {fmt(v, 1)} sedes universitarias en OSM por cada 100.000 habitantes.", p))
ADV.append({"key": "ciencia", "name": "Asesora de Ciencia", "role": "Ministra de Ciencia e I+D", "avatar": "👩‍🔬",
            "quote": "Más laboratorios y menos tertulias, por favor", "items": it})

# Capitán de Castillos
it = []
it.append(item(f"OSM tiene mapeados {fmt(len(OSMP['castles']))} castillos, torres y fortalezas en España."))
p, v = ptop("castles")[0]
it.append(pitem(f"La provincia con más castillos mapeados en OSM es {PN(p)}: {fmt(v)}.", p, prov=p))
p, v = ptop("castlesPer1000km2", filt=lambda p: PROVT[p].get("area", 0) > 1000)[0]
it.append(pitem(f"Por superficie gana {PN(p)}: {fmt(v, 1)} castillos por cada 1000 km² (entre provincias de más de 1000 km²: "
                f"Ceuta y Melilla quedan fuera de esta liga).", p, prov=p))
h = int(np.argmax(cnt["castles"]))
it.append(item(f"El hexágono más fortificado está en {G['muniName'][h]} ({PN(HPROV[h])}): {fmt(cnt['castles'][h])} castillos en OSM.", hex=h))
c, v = sorted(mil_city.items(), key=lambda t: -t[1])[0]
it.append(citem(f"{CN(c)} acumula {fmt(v)} instalaciones militares en OSM. Cuartel general del mapa.", c))
it.append(item(f"Faros vigilando la costa: {fmt(len(OSMP['lighthouses']))} (OSM). Ningún pirata pasa sin ser visto."))
ADV.append({"key": "castillos", "name": "Capitán de Castillos", "role": "Ministro de Defensa", "avatar": "🛡️",
            "quote": "Castilla no se llamó así por casualidad", "items": it})

# Alcaldesa de la España Vaciada
it = []
lose = [c for c in CODES if MT[c].get("popChange") is not None]
nl = sum(1 for c in lose if MT[c]["popChange"] < 0)
it.append(item(f"{fmt(nl)} de {fmt(len(lose))} municipios con dato en 2001 y {Y_PADRON} ({fmt(nl / len(lose) * 100, 0)} %) tienen hoy menos habitantes que en 2001 (INE)."))
p, v = ptop("dens", hi=False)[0]
it.append(pitem(f"{PN(p)} tiene {fmt(v, 1)} habitantes por km². Sí, Teruel existe; y {PN(p)} también.", p, prov=p))
p, v = ptop("popChange", hi=False)[0]
it.append(pitem(f"La provincia que más población ha perdido desde 2001 es {PN(p)}: {fmt(v, 1)} %.", p, prov=p))
c, v = mtop("pop", hi=False)[0]
tied = [x for x in CODES if MT[x].get("pop") == v]  # ties are common at the bottom (a handful of neighbours)
tied_names = [f"{CN(x)} ({PN(MUN[x]['prov'])})" for x in tied]
if len(tied) == 1:
    it.append(citem(f"El municipio más pequeño es {tied_names[0]}, con {fmt(v)} vecinos empadronados.", c))
elif len(tied) == 2:
    it.append(citem(f"Los municipios más pequeños empatan: {tied_names[0]} y {tied_names[1]}, con {fmt(v)} vecinos empadronados cada uno.", c))
else:
    it.append(citem(f"{tied_names[0]} es uno de los {len(tied)} municipios más pequeños, con {fmt(v)} vecinos empadronados.", c))
c, v = mtop("age65", minpop=100)[0]
it.append(citem(f"En {CN(c)} el {fmt(v, 1)} % de los vecinos tiene 65 años o más.", c))
lowH = (densH < 10)
it.append(item(f"El {fmt(lowH.mean() * 100, 0)} % de los hexágonos tiene menos de 10 hab/km² (umbral de 'desierto demográfico' de la UE); ahí vive el {fmt(popH[lowH].sum() / popH.sum() * 100, 1)} % de la población."))
ADV.append({"key": "vaciada", "name": "Alcaldesa de la España Vaciada", "role": "Ministra de Despoblación", "avatar": "🏘️",
            "quote": "Aquí hay sitio de sobra. Y cobertura, a ratos", "items": it})
for a in ADV:
    assert 4 <= len(a["items"]) <= 7, (a["key"], len(a["items"]))

# ------------------------------------------------------------------ explorer tables
SRC_SOCIO = {"pop": f"INE Padrón {Y_PADRON}", "pop2001": "INE Padrón", "popChange": "INE Padrón", "popPeakYear": "INE Padrón"}


def fdef(label, unit, desc, source):
    return {"label": label, "unit": unit, "desc": desc, "source": source}


MF = {}
for k, d in socio["fields"].items():
    if d.get("level") == "muni":
        MF[k] = fdef(d["label"], d.get("unit", ""), d.get("desc", ""), f"INE ({d.get('year')})" if k != "tertiary" else "Eurostat")
for k in ("biz", "bizSh_ind", "bizSh_constr", "bizSh_comtrhost", "bizSh_serv", "unempReg", "hotelNights", "aptNights"):
    d = econ["fields"][k]
    MF[k] = fdef(d["label"], d.get("unit", ""), d.get("desc", ""), {"biz": f"INE DIRCE {Y_DIRCE}", "unempReg": "SEPE " + _SEPE_YM}.get(k[:3] if k.startswith("biz") else k, "INE"))
MF.update({
    "area": fdef("Superficie", "km²", "Superficie oficial (Wikidata P2046); es-atlas donde falta o no cuadra", "Wikidata / IGN es-atlas"),
    "dens": fdef("Densidad", "hab/km²", "Población / superficie", "INE + Wikidata"),
    "bizPer1k": fdef("Empresas por 1000 hab", "empresas/1000 hab", "Empresas activas por mil habitantes", f"INE DIRCE {Y_DIRCE}"),
    "touristNightsPc": fdef("Pernoctaciones por habitante", "noches/hab", "Hoteles + apartamentos turísticos (solo puntos turísticos INE)", f"INE EOH/EOAP {Y_TOUR}"),
    "bic": fdef("BIC", "BIC", "Bienes de Interés Cultural en Wikidata (recuento relativo)", "Wikidata"),
    "bars": fdef("Bares", "bares", "Bares en OSM (mínimo)", "OSM"),
    "barsPer10k": fdef("Bares por 10.000 hab", "bares/10.000 hab", "", "OSM + INE"),
    "churches": fdef("Iglesias y ermitas", "templos", "", "OSM"),
    "churchesPer10k": fdef("Templos por 10.000 hab", "templos/10.000 hab", "", "OSM + INE"),
    "barChurch": fdef("Ratio bar/iglesia", "bares/templo", "", "OSM"),
    "castles": fdef("Castillos", "castillos", "", "OSM"),
    "museums": fdef("Museos", "museos", "", "OSM"),
    "universities": fdef("Sedes universitarias", "sedes", "", "OSM"),
    "roundabouts": fdef("Rotondas", "rotondas", "Tramos fusionados a < 60 m", "OSM"),
    "roundaboutsPer100km2": fdef("Rotondas por 100 km²", "rotondas/100 km²", "", "OSM"),
    "mercadona": fdef("Mercadonas", "tiendas", "", "OSM"),
    "mercadonaKm": fdef("Distancia al Mercadona", "km", "Desde el punto representativo del municipio (0 si hay uno en el término)", "OSM"),
    "windTurbines": fdef("Aerogeneradores", "molinos", "", "OSM"),
    "beaches": fdef("Playas", "playas", "Playas con nombre", "OSM"),
    "fireHa": fdef("Hectáreas quemadas 2016-2025", "ha", "Incendios cartografiados por EFFIS (unas 30 ha o más), asignados por su centro", "EFFIS"),
    "elev": fdef("Altitud (hexágono)", "m", "Altitud media del hexágono principal (en las ciudades, el hexágono de la ciudad)", "AWS Terrain Tiles"),
    "tmaxJul": fdef("Máxima de julio", "°C", "Media 2015-2024, interpolada", "E-OBS / ERA5"),
    "tminJan": fdef("Mínima de enero", "°C", "Media 2015-2024, interpolada", "E-OBS / ERA5"),
    "precipYear": fdef("Precipitación anual", "mm", "Media 2015-2024, interpolada", "E-OBS / ERA5"),
    "hotDays": fdef("Días ≥ 35 °C", "días/año", "", "E-OBS / ERA5"),
    "frostDays": fdef("Días de helada", "días/año", "", "E-OBS / ERA5"),
    **({"sunHours": fdef("Horas de sol", "h/año", SUN_HOW[:1].upper() + SUN_HOW[1:], "Open-Meteo / AEMET" if SUN_OM else "NASA POWER / AEMET" if SUN_PW else "AEMET")} if SUN else {}),
    "pop2021": fdef("Población 2021", "hab", "Habitantes empadronados a 1 de enero de 2021", "INE Padrón"),
    "popChange21": fdef("Boom post-pandemia", "%", f"Variación de población 2021-{Y_PADRON} (padrón a 1 de enero)", "INE Padrón"),
})
# round 3: the figures of the two municipal lenses, under the names of their hexes.json columns (a lens finds its variable)
_ED_DESC = "Población de 15 años o más con estudios superiores terminados (universidad o FP de grado superior)"
_UR_DESC = "Parados registrados en el SEPE por cada 100 habitantes de 16 a 64 años; no es la tasa de paro de la EPA"
_UR_SRC = f"SEPE {_ym.group(1)}-{_ym.group(2)} + INE Censo anual {_P16_Y}" if _ym else f"SEPE + INE Censo anual {_P16_Y}"
if any(MT[c].get("eduHigher") is not None for c in CODES):
    MF["eduHigher"] = fdef("Titulados superiores", "%", _ED_DESC, f"INE Censo anual {_EDU_Y}")
if any(MT[c].get("unempRegPct") is not None for c in CODES):
    MF["unempRegPct"] = fdef("Parados SEPE por 100 hab.", "parados/100 hab.", _UR_DESC + " (no se publica la cifra de los municipios con entre 1 y 4 parados)", _UR_SRC)
ND = {"pop": 0, "pop2001": 0, "popPeakYear": 0, "incomePerson": 0, "incomeHousehold": 0, "incomeMedianUC": 0, "biz": 0,
      "unempReg": 0, "pop2021": 0, "hotelNights": 0, "aptNights": 0, "area": 1, "dens": 1, "bizSh_ind": 4, "bizSh_constr": 4,
      "bizSh_comtrhost": 4, "bizSh_serv": 4, "mercadonaKm": 1, "fireHa": 0, "elev": 0, "precipYear": 0, "hotDays": 0, "frostDays": 0, "sunHours": 0}
mcols = {"code": CODES, "name": [MUN[c]["name"] for c in CODES], "prov": [MUN[c]["prov"] for c in CODES],
         "hex": [cityHex.get(c, MAINHEX[c]) for c in CODES]}  # cities link to their own city hex
for k in MF:
    mcols[k] = [rnd(MT[c].get(k), ND.get(k, 1 if k not in ("barChurch",) else 2)) for c in CODES]
for k in ("bars", "churches", "castles", "museums", "universities", "roundabouts", "mercadona", "windTurbines", "beaches", "bic"):
    mcols[k] = [int(MT[c].get(k) or 0) for c in CODES]
ex_munis = {"fields": MF, "cols": mcols}

PF = {}
for k, d in socio["fields"].items():
    if d.get("level") in ("prov", "ccaa") or k in ("incomePerson", "incomeHousehold", "incomeMedianUC", "gini", "p80p20", "age65", "foreign"):
        if any(PROVT[p].get(k) is not None for p in PCODES):
            PF[k] = fdef(d["label"], d.get("unit", ""), d.get("desc", ""), "Eurostat" if k == "tertiary" else f"INE ({d.get('year')})")
for k in ("gdp", "gdpPc", "gva", "gvaPerWorker", "empTot", "gvaSh_agri", "gvaSh_ind", "gvaSh_constr", "gvaSh_trade", "gvaSh_biz", "gvaSh_pub",
          "hotelNights", "hotelForeignSh", "aptNights", "biz", "unempReg"):
    d = econ["fields"][k]
    PF[k] = fdef(d["label"], d.get("unit", ""), d.get("desc", ""), "INE" if k in ("gdp", "gdpPc", "hotelNights", "hotelForeignSh", "aptNights", "biz") else ("SEPE" if k == "unempReg" else "Eurostat"))
PF.update({
    "pop": fdef("Población", "hab", f"Suma de municipios (Padrón {Y_PADRON})", "INE"),
    "area": MF["area"], "dens": MF["dens"], "popChange": fdef("Variación de población desde 2001", "%", "", "INE"),
    "popChange21": fdef("Boom post-pandemia", "%", f"Variación de población 2021-{Y_PADRON} (suma de municipios)", "INE"),
    "rd_pct_gdp": fdef("Gasto en I+D (CCAA)", "% PIB", "Dato de la comunidad autónoma", "Eurostat / INE 2024"),
    "guiri": fdef("Guirímetro", "noches/hab", "Pernoctaciones de no residentes (hoteles + apartamentos) por habitante", f"INE EOH/EOAP {Y_TOUR}"),
    "bars": MF["bars"], "barsPer10k": MF["barsPer10k"], "churches": MF["churches"], "churchesPer10k": MF["churchesPer10k"],
    "barChurch": MF["barChurch"], "castles": MF["castles"], "castlesPer1000km2": fdef("Castillos por 1000 km²", "castillos/1000 km²", "", "OSM"),
    "museums": MF["museums"], "universities": MF["universities"], "roundabouts": MF["roundabouts"],
    "roundabouts100": fdef("Rotondas por 100 km²", "rotondas/100 km²", "", "OSM"), "mercadona": MF["mercadona"],
    "mercadonaKm": fdef("Distancia media al Mercadona", "km", "Media de los hexágonos", "OSM"),
    "windTurbines": MF["windTurbines"], "beaches": MF["beaches"], "bic": MF["bic"], "fireHa": MF["fireHa"],
    "quakes": fdef("Terremotos M ≥ 3 desde 1980", "sismos", "Epicentro en hexágonos de la provincia", "USGS + EMSC"),
    "elev": fdef("Altitud media", "m", "", "AWS Terrain Tiles"),
    "tmaxJul": MF["tmaxJul"], "tminJan": MF["tminJan"], "precipYear": MF["precipYear"], "hotDays": MF["hotDays"], "frostDays": MF["frostDays"], **({"sunHours": MF["sunHours"]} if SUN else {}),
})
# round 3: the province's own census figure, and its registered unemployment (sum of the published municipalities) per 100
# people aged 16-64 (set here, after the advisors: the Cuñado's pairs do not see them)
for p in PCODES:
    d = censo["prov"].get(p) or {}
    if d.get("eduHigher") is not None:
        PROVT[p]["eduHigher"] = d["eduHigher"]
    if d.get("pop1664") and PROVT[p].get("unempReg") is not None:
        PROVT[p]["unempRegPct"] = PROVT[p]["unempReg"] / d["pop1664"] * 100
if any(PROVT[p].get("eduHigher") is not None for p in PCODES):
    PF["eduHigher"] = fdef("Titulados superiores", "%", _ED_DESC + " (dato provincial del censo)", f"INE Censo anual {_EDU_Y}")
if any(PROVT[p].get("unempRegPct") is not None for p in PCODES):
    PF["unempRegPct"] = fdef("Parados SEPE por 100 hab.", "parados/100 hab.", _UR_DESC + " (suma de los municipios publicados)", _UR_SRC)
# a field source that does not say its year («INE», «Eurostat», «OSM»...) gets it: the field's own year from socio / economy,
# or the period of the figures the join computes
_POPY = socio["fields"]["pop"]["year"]
_FY = {k: d.get("year") for k, d in list(socio["fields"].items()) + list(econ["fields"].items())}
_FY.update({"pop": _POPY, "dens": _POPY, "popChange": f"2001-{_POPY}", "popChange21": f"2021-{_POPY}", "fireHa": "2016-2025",
            "quakes": f"1980-{clim['sources'][3]['year']}", "elev": grid["sources"][1]["year"], "bic": cult["sources"][0]["year"],
            **{k: CLIM_P for k in ("tmaxJul", "tminJan", "precipYear", "hotDays", "frostDays")}, "pop2021": 2021, "sunHours": "1991-2020"})
_SRC_FIX = {"OSM + INE": f"OSM ({OSM_YEAR}) + INE ({_POPY})", "INE + Wikidata": f"INE ({_POPY}) + Wikidata ({cult['sources'][0]['year']})",
            "Wikidata / IGN es-atlas": f"Wikidata ({cult['sources'][0]['year']}) / IGN es-atlas ({grid['sources'][0]['year']})"}
for _F in (MF, PF):
    for k, fd in _F.items():
        fd["source"] = _SRC_FIX.get(fd["source"]) or with_year(fd["source"], _FY.get(k))
pcols = {"code": PCODES, "name": [PROVN[p] for p in PCODES], "ccaa": [(SP.get(p) or {}).get("ccaa") for p in PCODES],
         "hex": [cityHex.get(provcap(p)) for p in PCODES]}
for k in PF:
    pcols[k] = [rnd(PROVT[p].get(k), 0 if k in ("pop", "gdp", "gdpPc", "gva", "gvaPerWorker", "empTot", "hotelNights", "aptNights", "biz",
                                                  "unempReg", "area", "bars", "churches", "castles", "museums", "universities", "roundabouts",
                                                  "mercadona", "windTurbines", "beaches", "bic", "fireHa", "quakes", "elev", "precipYear", "sunHours")
                    else 4 if "Sh" in k else 2) for p in PCODES]
ex_provs = {"fields": PF, "cols": pcols}

# ------------------------------------------------------------------ geo.json
geo_out = {k: GL[k] for k in ("neighbors", "rivers", "seaLabels", "provLabels") if k in GL}
geo_out["insets"] = [{"id": i["id"], "label": i["label"], "box": i["box"]} for i in GL.get("insets", [])]
if "frame" in GL:
    geo_out["frame"] = GL["frame"]
# one label point per comunidad autónoma (like provLabels): the hex deepest inside the community (most hex steps from
# its border or the coast), ties broken by distance to the centroid of its hexes. Post-inset coordinates (Canarias in its box).
CCAA_SHORT = {"03": "Asturias", "04": "Baleares", "09": "Cataluña", "13": "Madrid", "14": "Murcia", "15": "Navarra",
              "16": "País Vasco", "18": "Ceuta", "19": "Melilla"}
_depth = np.full(N, -1)
_front = [i for i in range(N) if len(NEI[i]) < 6 or any(HCCAA[j] != HCCAA[i] for j in NEI[i])]
for i in _front:
    _depth[i] = 0
while _front:
    nxt = []
    for i in _front:
        for j in NEI[i]:
            if _depth[j] < 0 and HCCAA[j] == HCCAA[i]:
                _depth[j] = _depth[i] + 1
                nxt.append(j)
    _front = nxt
ccaaLabels = []
for k in sorted({x for x in HCCAA if x}):
    ids = [i for i in range(N) if HCCAA[i] == k]
    cx, cy = HX[ids].mean(), HY[ids].mean()
    h = max(ids, key=lambda i: (_depth[i], -math.hypot(HX[i] - cx, HY[i] - cy)))
    name = CCAAN.get(k, k)
    ccaaLabels.append({"ccaa": k, "name": name, "short": CCAA_SHORT.get(k, name.split("/")[0]), "x": int(HX[h]), "y": int(HY[h]), "hex": int(h)})
geo_out["ccaaLabels"] = ccaaLabels
log("ccaaLabels:", [(l["short"], int(_depth[l["hex"]])) for l in ccaaLabels])
# round 3: roads, rail and high-speed lines as chains of neighbouring hex ids (work/out/ways.json; a layer whose download
# failed is not there and its key stays out)
for k in ("roads", "rail", "ave"):
    if ways.get(k):
        geo_out[k] = ways[k]
log("ways:", {k: len(geo_out[k]) for k in ("roads", "rail", "ave") if k in geo_out})

# ------------------------------------------------------------------ meta.json
SOURCES = []
seen = set()
for d in (grid, socio, econ, cult, clim, osm):
    for s in d.get("sources", []):
        k = (s.get("name"), s.get("url"))
        if k in seen:
            continue
        seen.add(k)
        SOURCES.append({"name": s.get("name"), "publisher": s.get("publisher"), "url": s.get("url"), "license": s.get("license"),
                        "year": s.get("year"), **({"curated": True} if s.get("curated") else {}), "id": s.get("id")})
if SUN:
    SOURCES.append({"name": "Valores climatológicos normales 1991-2020 (insolación) de las estaciones principales", "publisher": "AEMET OpenData",
                    "url": "https://opendata.aemet.es/", "license": "Reutilización con atribución (© AEMET)", "year": 2020, "id": "aemet_normals"})
if SUN_PW:
    SOURCES.append({"name": "POWER Climatology API: índice de claridad mensual (ALLSKY_KT, CERES), para el patrón de horas de sol", "publisher": "NASA Langley Research Center",
                    "url": "https://power.larc.nasa.gov/", "license": "Uso libre con atribución (NASA POWER)", "year": 2024, "id": "nasa_power_kt"})
if SUN_OM:
    SOURCES.append({"name": "Historical Weather API (ERA5): sunshine_duration 2023", "publisher": "Open-Meteo",
                    "url": "https://open-meteo.com/", "license": "CC BY 4.0", "year": 2023, "id": "openmeteo_sun"})
if WD_ROWS:
    SOURCES.append({"name": "Wikidata: superficie (P2046) y altitud (P2044) de los municipios por código INE (P772)", "publisher": "Wikidata",
                    "url": "https://query.wikidata.org/", "license": "CC0", "year": int(WD_FETCHED[:4]), "id": "wikidata_muni"})
for s in censo["sources"] + ways["sources"]:  # round 3, at the end so the sources above keep their place
    if (s.get("name"), s.get("url")) not in seen:
        seen.add((s.get("name"), s.get("url")))
        SOURCES.append({"name": s.get("name"), "publisher": s.get("publisher"), "url": s.get("url"), "license": s.get("license"),
                        "year": s.get("year"), **({"curated": True} if s.get("curated") else {}), "id": s.get("id")})
# ---- what each source is, what it feeds and how old the cached copy is (meta.sources[] new keys; nothing above changes)
# url: the agents keep the endpoint they downloaded from; the site gets a page a person can open (four endpoints gave
# 404 or a bare file). "" = no single page (each monument cites its own source in wonders.json).
SRC_URL = {"terrarium": "https://registry.opendata.aws/terrain-tiles/", "emsc_fdsn": "https://www.seismicportal.eu/",
           "es_atlas": "https://github.com/martgnz/es-atlas", "curated_visits": ""}
SRC_LICENSE_ES = {  # licenseEs: the license in Spanish where the agents kept it in English (the rest: equal to license)
    "es_atlas": "ISC (datos: CC BY 4.0, IGN)", "terrarium": "Varias licencias abiertas (ver la atribución de Mapzen)",
    "ne_rivers": "Dominio público", "usgs_fdsn": "Dominio público", "naturalearth": "Dominio público",
    "nasa_power": "Dominio público (NASA)", "effis_ba": "Política de datos de Copernicus EMS / EFFIS (uso libre con atribución)",
    "ne_roads": "Dominio público", "ne_railroads": "Dominio público",
}
SRC_PUBLISHER = {"curated_visits": "Varios (cada monumento cita el suyo)"}  # the publisher as the site prints it
SRC_INFO = {  # id: (nameEs, group, note, cached files under work/raw)
    "es_atlas": ("es-atlas 0.6.0: municipios, provincias y comunidades (lindes del IGN/CNIG)", "territorio",
                 "Lindes simplificados (cuantizados a unos 190 m): las superficies de los municipios pequeños salen cortas, por eso la superficie oficial viene de Wikidata.",
                 ["geo/es_municipalities.json", "geo/es_provinces.json", "geo/es_autonomous_regions.json"]),
    "terrarium": ("Teselas de relieve Terrain Tiles (Terrarium, nivel 9)", "territorio",
                  "Píxel de unos 240 m y 61 muestras por hexágono: cumbres y valles se suavizan; el mar cuenta como 0 m.", ["geo/terrarium/**/*.png"]),
    "clc2018": ("CORINE Land Cover 2018 (servicio WMS INSPIRE de Ocupación del Suelo del IGN)", "territorio",
                "Leída del mapa del IGN a 90 m por píxel; cada hexágono se queda con la clase mayoritaria y la segunda no se ve.",
                ["geo/clc/*", "geo/idee_ocs_caps.xml"]),
    "ne_rivers": ("Natural Earth: ríos a escala 1:10 millones (y suplemento europeo)", "territorio",
                  "Escala 1:10 millones: solo los ríos principales.", ["geo/ne_10m_rivers.geojson", "geo/ne_10m_rivers_europe.geojson"]),
    "ine_padron": (f"Cifras oficiales de población (revisión del Padrón municipal) 1996-{Y_PADRON}", "gente",
                   "Población a 1 de enero; los municipios creados después de 2001 no tienen dato de 2001.", ["socio/t29005.csv"]),
    "ine_adrh": ("Atlas de Distribución de Renta de los Hogares (ADRH)", "gente",
                 "Sale de datos fiscales; el INE no publica la renta de los municipios muy pequeños ni el Gini de los pequeños (secreto estadístico).",
                 ["socio/t30824.csv", "socio/t37677.csv", "socio/t30832.csv", "socio/t53689.csv", "socio/t53688.csv", "socio/t53776.csv"]),
    "ine_epa": ("Encuesta de Población Activa: tasa de paro por provincia", "gente",
                "Es una encuesta: solo hay dato por provincia y toda la provincia se pinta igual.", ["socio/t65349.csv"]),
    "ine_idb": ("Indicadores Demográficos Básicos (por provincia)", "gente", "Solo hay dato por provincia.",
                ["socio/t77117.csv", "socio/t67223.csv", "socio/t77157.csv", "socio/t77116.csv"]),
    "eurostat_edat": ("Población por nivel de estudios y región NUTS 2 (edat_lfse_04)", "gente",
                      "Solo hay dato por comunidad autónoma; Ceuta y Melilla tienen muestra pequeña y saltan mucho de un año a otro.",
                      ["socio/eurostat_edat_lfse_04.json"]),
    "ine_cre": ("Contabilidad Regional de España (PIB provincial, 2024)", "economia",
                "Solo hay dato por provincia: el Oro reparte el PIB provincial entre hexágonos según su población.", ["economy/cre_82284.csv", "economy/cre_82285.csv"]),
    "eurostat_gva": ("Valor añadido bruto a precios básicos por región NUTS 3 (nama_10r_3gva)", "economia",
                     "Por provincia solo se publican siete ramas: el desglose fino solo existe por comunidad.", ["economy/gva.json"]),
    "eurostat_emp": ("Empleo por región NUTS 3 (nama_10r_3empers)", "economia",
                     "Las mismas siete ramas que el VAB; cuenta el empleo donde se trabaja, no donde se vive.", ["economy/emp.json"]),
    "ine_dirce": (f"DIRCE: empresas por municipio y actividad principal ({Y_DIRCE})", "economia",
                  "Cuenta empresas, no trabajadores, y solo da el desglose por actividad en los municipios grandes.", ["economy/dirce_4721.csv"]),
    "ine_eoh": (f"Encuesta de Ocupación Hotelera {Y_TOUR}", "economia",
                "Por municipio solo hay dato en los puntos turísticos, algunos con menos de doce meses publicados; el resto de la provincia se reparte por población.",
                ["economy/eot_2074.csv", "economy/eot_2078.csv"]),
    "ine_eoap": (f"Encuesta de Ocupación en Apartamentos Turísticos {Y_TOUR}", "economia",
                 "Solo hay dato en los puntos turísticos y en las provincias con más pernoctaciones.", ["economy/eot_2082.csv", "economy/eot_2063.csv"]),
    "eurostat_rd": ("Gasto en I+D por sector y región NUTS 2 (rd_e_gerdreg)", "economia", "Solo hay dato por comunidad autónoma.",
                    ["economy/rd_eurostat.json"]),
    "sepe_paro": ("Paro registrado por municipios (SEPE, fichero mensual)", "economia",
                  "Es paro registrado, no la tasa de la EPA; no se publica la cifra de los municipios con entre 1 y 4 parados.", ["economy/paro_%d.csv" % vintage.SEPE_YEAR]),
    "wikidata": ("Wikidata (consultas SPARQL)", "curadas",
                 "Enciclopedia colaborativa: la cobertura es incompleta y los BIC son un índice relativo, no el registro oficial del Ministerio de Cultura.",
                 ["culture/wd_*.json", "culture/wbsearch_cache.json"]),
    "oapn_visitantes": ("Visitantes a los Parques Nacionales Españoles. Año 2025", "curadas",
                        "Cada parque cuenta sus visitantes a su manera: compara con cariño.", ["culture/oapn_visitantes_2025.pdf", "culture/oapn_2025.txt"]),
    "eswiki_fiti": ("Fiestas de Interés Turístico Internacional (lista de Wikipedia)", "curadas",
                    "Cada fiesta remite a su resolución del BOE; el punto es el municipio sede (en las de varios municipios, uno representativo).",
                    ["culture/eswiki_fiti.json", "culture/eswiki_fiti.txt"]),
    "eswiki_vinos": ("Anexo:Vinos de España (DO y DOCa)", "curadas",
                     "Lista de hacia 2016: pueden faltar denominaciones recientes, y el punto es una localidad de referencia, no la zona entera.",
                     ["culture/eswiki_vinos.txt"]),
    "curated_visits": ("Visitantes de monumentos y museos (memorias y notas oficiales)", "curadas",
                       "Cada monumento cita su propia memoria, de años distintos: no compares al detalle. Los que no publican cifra verificable van sin ella.",
                       ["culture/wd_top_visited.json"]),
    "curated": ("Listas curadas (LaLiga 2025-26, jamón DOP/IGP, lugares meme)", "curadas",
                "Hechos bien conocidos elegidos a mano; las coordenadas y los aforos vienen de Wikidata.",
                ["culture/wd_laliga_stadiums.json", "culture/wd_stadium_caps.json", "culture/wd_meme_spots.json"]),
    "openmeteo_era5": ("Open-Meteo: API de tiempo histórico (reanálisis ERA5 / ERA5-Land)", "clima",
                       "Reanálisis, no estaciones: solo se usa en Baleares y en parte de Canarias, donde E-OBS casi no tiene celdas.", ["climate/om_batches/*.json"]),
    "eobs": ("E-OBS v31.0e: malla diaria de 0,25° (media del conjunto)", "clima",
             "Malla de unos 25 km interpolada desde estaciones: suaviza la montaña. Uso no comercial con atribución.", ["climate/eobs/*.nc", "climate/eobs_cells.json"]),
    "nasa_power": ("NASA POWER: API diaria por punto (MERRA-2)", "clima",
                   "Solo Ceuta y Melilla: celda de medio grado, muy marina, con mínimas algo altas.",
                   ["climate/power_ceuta.json", "climate/power_melilla.json", "climate/power_points.json"]),
    "usgs_fdsn": ("Catálogo de terremotos ComCat del USGS (servicio FDSN)", "clima",
                  "Desde hacia 2010 casi no lista sismos de magnitud 3 a 4 en la Península: lo completa EMSC.", ["climate/usgs_*.geojson"]),
    "emsc_fdsn": ("Catálogo de terremotos del EMSC-CSEM (servicio FDSN)", "clima",
                  "Completa a USGS e incluye las localizaciones del IGN; los sismos repetidos entre catálogos se quitan.", ["climate/emsc_*.txt"]),
    "effis_ba": ("EFFIS: áreas quemadas (Servicio de Gestión de Emergencias de Copernicus)", "clima",
                 "Solo incendios de unas 30 ha o más vistos por satélite: no es la estadística oficial completa, y 2025 puede ser provisional.",
                 ["climate/effis_*.json", "climate/effis_caps.xml"]),
    "naturalearth": ("Natural Earth: países (Admin 0)", "territorio", "Escala de atlas: contornos simplificados.",
                     ["climate/ne.geojson", "geo/ne_50m_admin0.geojson"]),
    "osm": (osm["sources"][0]["name"].replace("consulta Overpass API", "consulta a la API Overpass"), "osm",
            "Mapa colaborativo: los recuentos son mínimos de lo que los voluntarios han mapeado, no un censo. Hay más bares. Siempre hay más bares.",
            ["osm/*.tsv"]),
    "aemet_normals": ("Valores climatológicos normales 1991-2020 (insolación) de las estaciones principales", "clima",
                      "Solo las estaciones principales que miden el sol; entre ellas se interpola.",
                      ["climate/aemet_normals/*.json", "climate/aemet_sun.json", "climate/aemet_inventory.json"]),
    "nasa_power_kt": ("NASA POWER, climatología: índice de claridad mensual (ALLSKY_KT, CERES), para el patrón de horas de sol", "clima",
                      "Celdas de 1° (unos 100 km): suaviza extremos como la costa cantábrica o las cumbres.", ["climate/power_kt_*.json", "climate/sun_power.json"]),
    "openmeteo_sun": ("Open-Meteo, tiempo histórico (ERA5): horas de sol de 2023", "clima",
                      "El reanálisis cuenta de más el sol, sobre todo en costas nubosas e islas: se reescala con AEMET.", ["climate/sun_batches/*.json", "climate/sun_om.json"]),
    "wikidata_muni": ("Wikidata: superficie (P2046) y altitud (P2044) de los municipios por código INE (P772)", "territorio",
                      "Tiene algún error de unidades: un valor que no cuadra con el mapa se descarta y se usa la superficie de es-atlas.",
                      ["join/wikidata_muni_area_elev.json"]),
    "ine_censo": (f"Censo anual de población: nivel de estudios ({_EDU_Y}) y población de 16 a 64 años ({_P16_Y}) por municipio", "gente",
                  "Sale de registros administrativos cruzados por el INE, sin encuesta; no publica los estudios de los municipios muy pequeños "
                  "(secreto estadístico). Ya no hay padrón por edad y municipio: la población de 16 a 64 años es la del censo anual.",
                  ["socio/censo2021/*"]),
    "ne_roads": ("Natural Earth: carreteras a escala 1:10 millones", "territorio",
                 "Escala de atlas: solo autovías, autopistas y carreteras nacionales principales. Cada tramo se encaja en la cadena de hexágonos "
                 "por los que pasa: el trazado es de hexágono en hexágono, no el de la carretera.", ["geo/ne_roads/*"]),
    "ne_railroads": ("Natural Earth: ferrocarriles a escala 1:10 millones", "territorio",
                     "Escala de atlas y de hace años: puede faltar alguna línea nueva o quedar alguna cerrada. Encajado de hexágono en hexágono, "
                     "como las carreteras.", ["geo/ne_railroads/*"]),
    "renfe_gtfs": ("Renfe: horarios de alta velocidad, larga distancia y media distancia (GTFS)", "territorio",
                   "El fichero de horarios no trae el trazado de las vías: el AVE se dibuja en línea recta entre estaciones seguidas de los "
                   "trenes AVE, AVLO, Euromed y Avant, o por tierra donde la recta se metería en el mar.", ["geo/renfe_gtfs/*"]),
}
LENS_SRC = {  # lens key -> source ids it is computed from
    "terreno": ["terrarium", "clc2018", "ne_rivers", "es_atlas", "naturalearth"], "elev": ["terrarium"],
    "dens": ["ine_padron", "wikidata_muni", "es_atlas"], "pop": ["ine_padron", "es_atlas"], "renta": ["ine_adrh"], "paro": ["ine_epa"],
    "pib": ["ine_cre"], "edad65": ["ine_adrh"], "extranjeros": ["ine_adrh"], "estudios": ["eurostat_edat"], "vida": ["ine_idb"],
    "lluvia": _CLIM_IDS, "terremotos": ["usgs_fdsn", "emsc_fdsn"], "incendios": ["effis_ba"], "siesta": _CLIM_IDS, "chicharra": _CLIM_IDS,
    "sol": _SUN_IDS, "abrigate": _CLIM_IDS, "bares": ["osm", "ine_padron"], "barIglesia": ["osm"], "rotondas": ["osm", "wikidata_muni"],
    "mercadona": ["osm"], "vaciada": ["ine_padron"], "guirimetro": ["ine_eoh", "ine_eoap", "ine_padron"], "molinos": ["osm"],
    "castillos": ["osm"], "fe": ["osm", "ine_padron"], "desigualdad": ["ine_adrh"], "edadMedia": ["ine_adrh"], "maternidad": ["ine_idb"],
    "boom": ["ine_padron"], "cantera": ["ine_adrh"], "heladas": _CLIM_IDS, "mili": ["osm"], "solterometro": ["ine_adrh"], "mercaLidl": ["osm"],
    "titulados": ["ine_censo"], "paroRegistrado": ["sepe_paro", "ine_censo"],
}
RES_SRC = {"nuclear": ["osm"], "aeropuerto": ["osm"], "puerto": ["osm"], "vino": ["eswiki_vinos", "clc2018"], "jamón": ["curated", "clc2018"],
           "mina": ["osm"], "eólica": ["osm"], "solar": ["osm"], "naranjas": ["clc2018"], "aceite": ["clc2018"], "pesca": ["osm"], "castillo": ["osm"]}
SRC_ALSO = {  # other places of the site each source feeds
    "es_atlas": ["Municipio, provincia y comunidad de cada hexágono", "Reparto de los datos municipales entre hexágonos"],
    "terrarium": ["Relieve del Terreno"], "clc2018": ["Cubierta del Terreno", "Distrito Huerta"], "ne_rivers": ["Ríos del mapa"],
    "ine_padron": ["Población de ciudades y taifas", "Explorador", "Tesoro del Reino (súbditos)"], "ine_adrh": ["Fichas de ciudad y de la taifa", "Explorador"],
    "ine_epa": ["Fichas de ciudad (paro de su provincia)", "Ministra de Economía", "Explorador", "Tesoro del Reino (paro)"], "ine_idb": ["El Cuñado", "Explorador"],
    "eurostat_edat": ["Asesora de Ciencia", "Explorador"], "ine_cre": ["Ministra de Economía", "Explorador", "Tesoro del Reino (PIB)"],
    "eurostat_gva": ["Ficha de la taifa (sectores)", "Distrito Zona Industrial", "Explorador"], "eurostat_emp": ["Distrito Huerta", "Explorador"],
    "ine_dirce": ["Gremios de las fichas de ciudad", "Distritos Zona Industrial, Distrito Financiero y Barrio Tech", "Explorador"],
    "ine_eoh": ["Distrito Zona Turística", "Guía de Guiris", "Explorador"], "ine_eoap": ["Distrito Zona Turística", "Guía de Guiris", "Explorador"],
    "eurostat_rd": ["Asesora de Ciencia", "Explorador"], "sepe_paro": ["Explorador (paro registrado)"],
    "wikidata": ["Maravillas Patrimonio Mundial", "Distrito Centro Histórico", "Coordenadas de las ciudades", "Aforo de los estadios"],
    "oapn_visitantes": ["Maravillas: parques nacionales"], "curated_visits": ["Maravillas: monumentos y museos más visitados", "Guía de Guiris"],
    "curated": ["Maravillas: estadios y lugares meme", "Distrito Estadio"],
    "openmeteo_era5": ["Clima de Baleares y de parte de Canarias"], "eobs": ["La Abuela", "Clima de las fichas de ciudad", "Explorador"],
    "nasa_power": ["Clima de Ceuta y Melilla"], "usgs_fdsn": ["Explorador"], "emsc_fdsn": ["Explorador"], "effis_ba": ["Explorador"],
    "naturalearth": ["Siluetas de los vecinos («Aquí hay dragones»)", "Máscara de tierra del clima"],
    "osm": ["Distritos de las ciudades", "Asesores", "Explorador", "Tesoro del Reino (bares, templos y rotondas)"], "aemet_normals": ["Horas de sol de las fichas de ciudad"],
    "nasa_power_kt": ["Horas de sol de las fichas de ciudad"], "openmeteo_sun": ["Horas de sol de las fichas de ciudad"],
    "wikidata_muni": ["Superficie y densidad de los municipios", "Altitud de las ciudades"],
    "ine_censo": ["Explorador"], "ne_roads": ["Caminos del mapa: carreteras"], "ne_railroads": ["Caminos del mapa: ferrocarril"],
    "renfe_gtfs": ["Caminos del mapa: AVE"],
}
RAW = os.path.join(WORK, "raw")


RECOMPUTED = {"climate/eobs_cells.json", "climate/power_points.json", "climate/aemet_sun.json", "climate/sun_power.json",
              "climate/sun_om.json"}


def cache_info(globs):
    """files, bytes and newest modification date (local) of a source's cached downloads under work/raw"""
    import glob
    fs = sorted({f for g in globs for f in glob.glob(os.path.join(RAW, g), recursive=True) if os.path.isfile(f)})
    if not fs:
        return 0, 0, None
    # summaries that a climate step rewrites on every run count as files, but their date is the run's, not the download's
    dated = [f for f in fs if os.path.relpath(f, RAW).replace(os.sep, "/") not in RECOMPUTED] or fs
    newest = max(os.path.getmtime(f) for f in dated)
    return len(fs), sum(os.path.getsize(f) for f in fs), datetime.date.fromtimestamp(newest).isoformat()


_used = {"lenses": defaultdict(list), "yields": defaultdict(list), "resources": defaultdict(list)}
for l in LENSES:
    for sid in LENS_SRC[l["key"]]:
        _used["lenses"][sid].append(l["key"])
for yk, parts in HOW_YIELDS_PARTS.items():
    for sid in dict.fromkeys(x for pt in parts for x in pt["sourceIds"]):
        _used["yields"][sid].append(yk)
for rk in RES:
    for sid in RES_SRC[rk]:
        _used["resources"][sid].append(rk)
for s in SOURCES:
    sid = s["id"]
    name_es, group, note, globs = SRC_INFO[sid]
    nf, nb, newest = cache_info(globs)
    if sid == "wikidata_muni":
        newest = WD_FETCHED
    if sid in SRC_URL:
        s["url"] = SRC_URL[sid]
    if sid in SRC_PUBLISHER:
        s["publisher"] = SRC_PUBLISHER[sid]
    s.update({"nameEs": name_es, "licenseEs": SRC_LICENSE_ES.get(sid, s["license"]), "group": group,
              "usedFor": {"lenses": _used["lenses"].get(sid, []), "yields": _used["yields"].get(sid, []),
                          "resources": _used["resources"].get(sid, []), "also": SRC_ALSO.get(sid, [])},
              "retrieved": newest, "files": nf, "bytes": nb, "note": note, "curated": bool(s.get("curated"))})
    if not nf:
        log("source without cached files:", sid)
_ids = {s["id"] for s in SOURCES}
for sid in {x for v in LENS_SRC.values() for x in v} | {x for v in RES_SRC.values() for x in v} | \
        {x for parts in HOW_YIELDS_PARTS.values() for pt in parts for x in pt["sourceIds"]}:
    if sid not in _ids:
        log("usedFor names a source that is not in meta.sources:", sid)
# ---- meta.method: how the map is built (grid, cities, relief, land cover), as numbers plus a sentence ready to print
# the relief thresholds and the CORINE grouping are those of work/scripts/geo/s5_write.py (copied here; the counts are
# read from grid.json, so a change there shows up as a count that no longer matches the rule)
TERRAIN_RULES = [  # (class, rule)
    ("llanura", "el resto: desnivel de menos de 250 m y altitud media de menos de 1.000 m"),
    ("colinas", "desnivel de 250 m o más, o altitud media de 1.000 m o más"),
    ("montaña", "desnivel de 600 m o más, o altitud media de 1.350 m o más"),
    ("alta montaña", "cumbre de 2.200 m o más, o altitud media de 1.750 m o más"),
]
TERRAIN_THRESH = {"colinas": {"relief": 250, "mean": 1000}, "montaña": {"relief": 600, "mean": 1350}, "alta montaña": {"max": 2200, "mean": 1750}}
COVER_CLC = {"urbano": [111, 112, 121, 122, 123, 124, 131, 132, 133, 141, 142], "cultivo": [211, 212, 213, 222, 241, 242, 243],
             "olivar y viñedo": [221, 223], "dehesa": [244], "pradera": [231, 321], "bosque": [311, 312, 313],
             "matorral": [322, 323, 324, 334], "desierto": [331, 333], "nieve y roca": [332, 335],
             "humedal": [411, 412, 421, 422, 423, 511, 512, 521, 522]}
_tc = Counter(G["terrain"])
_cc = Counter(G["cover"])
_origin = QR.get((0, 0))
_lf = [x for x in G["landFrac"] if x is not None]
_forced = sum(1 for x in _lf if x < 0.4)
_ncan = int(sum(G["inset"]))
_ge20 = sum(1 for c in city_codes if (mpop(c) or 0) >= 20000)
_tiers = Counter(c["tier"] for c in CITIES)
_shared = len(CITIES) - sum(1 for x in hexCity if x)
METHOD = {
    "grid": {"crs": "EPSG:3035", "crsName": "ETRS89 / LAEA Europa (proyección acimutal de Lambert de áreas iguales)", "orient": "pointy",
             "hexKm": 10, "hexR": grid["hexR"], "hexKm2": rnd(HEX_KM2, 1), "n": N, "nCanarias": _ncan, "landShare": 0.4, "nForced": _forced,
             "origin": {"q": 0, "r": 0, "hex": _origin, "label": "Puerta del Sol (Kilómetro Cero)"},
             "text": f"España en {fmtk(N)} hexágonos de 10 km entre lados opuestos ({fmtk(HEX_KM2, 1)} km² cada uno), dibujados en la proyección "
                     f"EPSG:3035 (ETRS89 / LAEA Europa), que conserva las superficies. Un hexágono entra si al menos el 40 % de sus puntos de "
                     f"muestra cae en un municipio español; {fmtk(_forced)} islotes y enclaves que no llegan a ese 40 % (Ceuta, Melilla, Llívia, Cabrera...) tienen su hexágono igualmente. "
                     f"El hexágono (0, 0) es el de la Puerta del Sol, el Kilómetro Cero. Canarias ({fmtk(_ncan)} hexágonos) va en su recuadro, "
                     "movida un número entero de hexágonos."},
    "cities": {"n": len(CITIES), "minPop": 20000, "nMinPop": _ge20, "nCapitalsBelow": len(CITIES) - _ge20,
               "tiers": [{"tier": 1, "minPop": 500000, "n": _tiers[1]}, {"tier": 2, "minPop": 100000, "n": _tiers[2]},
                         {"tier": 3, "minPop": 50000, "n": _tiers[3]}, {"tier": 4, "minPop": 0, "n": _tiers[4]}],
               "text": f"Una ciudad es un municipio de 20.000 habitantes o más (Padrón {socio['fields']['pop']['year']}), más toda capital de provincia o de "
                       f"comunidad y Ceuta y Melilla: {fmtk(len(CITIES))} ciudades" +
                       (f", {fmtk(len(CITIES) - _ge20)} de ellas capitales por debajo de esa cifra. " if len(CITIES) > _ge20 else "; todas las capitales pasan de esa cifra. ") +
                       f"Tamaño en el mapa: {fmtk(_tiers[1])} de 500.000 o más, {fmtk(_tiers[2])} de 100.000 o más, {fmtk(_tiers[3])} de 50.000 o más y "
                       f"{fmtk(_tiers[4])} más pequeñas. Cada ciudad va al hexágono de su centro (según Wikidata) o, si está ocupado, al libre más cercano" +
                       (f"; {fmtk(_shared)} no encuentran hueco y comparten hexágono con otra." if _shared else ".")},
    "terrain": {"source": "AWS Terrain Tiles (Terrarium, nivel 9)", "samples": 61, "thresholds": TERRAIN_THRESH,
                "classes": [{"key": k, "n": _tc[grid["enums"]["terrain"].index(k)], "rule": rule} for k, rule in TERRAIN_RULES],
                "text": "El relieve sale de 61 muestras de altitud por hexágono (teselas Terrarium de unos 240 m), con su media, su cumbre y su "
                        "desnivel (cumbre menos punto más bajo): alta montaña si la cumbre llega a 2.200 m o la media a 1.750 m; montaña, si el "
                        "desnivel llega a 600 m o la media a 1.350 m; colinas, si el desnivel llega a 250 m o la media a 1.000 m, y llanura en el "
                        "resto. Hay " + ", ".join(f"{fmtk(_tc[grid['enums']['terrain'].index(k)])} de {k}" for k, _ in TERRAIN_RULES[:-1]) +
                        f" y {fmtk(_tc[grid['enums']['terrain'].index(TERRAIN_RULES[-1][0])])} de {TERRAIN_RULES[-1][0]}."},
    "cover": {"source": "CORINE Land Cover 2018 (servicio WMS del IGN, 90 m por píxel)", "rule": "clase CORINE mayoritaria del hexágono, agrupada",
              "classes": [{"key": k, "n": _cc[i], "clc": COVER_CLC[k]} for i, k in enumerate(COVER)],
              "text": "La cubierta es la clase CORINE 2018 que más superficie ocupa en el hexágono, agrupada en diez: " +
                      "; ".join(f"{k} ({fmtk(_cc[i])} hexágonos; CORINE {', '.join(str(c) for c in COVER_CLC[k])})" for i, k in enumerate(COVER)) + "."},
}
assert sum(_tc.values()) == N and sum(_cc.values()) == N and set(COVER_CLC) == set(COVER)

_yrs = [s["year"] for s in SOURCES if isinstance(s.get("year"), int)]
_mid = sum(1 for y in _yrs if 2023 <= y <= 2025)
_years_txt = ("la mayoría de 2023 a 2025" if _mid > len(_yrs) / 2 else f"de {min(_yrs)} a {max(_yrs)}")
meta = {
    "title": "TAIFAS",
    "subtitle": "España en hexágonos: datos públicos reales con alma de juego de estrategia",
    "built": datetime.datetime.now().strftime("%Y-%m-%d %H:%M"),
    "sources": SOURCES,
    "howYields": HOW_YIELDS,
    "resourceRules": RES_RULES,
    "resourceCounts": RES_COUNTS,  # hexes showing each resource (one resource per hex, first rule that matches)
    "disclaimers": [
        f"Todas las cifras son datos públicos reales de distintos años según la fuente ({_years_txt}; el clima es la media 2015-2024 y los terremotos van desde 1980). Compara con cariño, no con rigor de tesis.",
        "OpenStreetMap es un mapa colaborativo: los recuentos (bares, iglesias, rotondas, castillos...) son mínimos de lo que los voluntarios han mapeado, no un censo. Hay más bares. Siempre hay más bares.",
        "Los datos municipales se reparten entre hexágonos por superficie; los provinciales y autonómicos (paro EPA, PIB, esperanza de vida, estudios) se pintan iguales en toda la provincia o comunidad.",
        "Clima 2015-2024 interpolado desde E-OBS (uso no comercial con atribución) y ERA5; en Ceuta y Melilla, NASA POWER. " + (("Las horas de sol son ERA5 (Open-Meteo 2023) reescalado con las normales 1991-2020 de las estaciones de AEMET: ERA5 cuenta de más el sol, sobre todo en costas nubosas e islas." if SUN_OM else
       f"Las horas de sol salen de la nubosidad mensual vista desde satélite (NASA POWER, celdas de 1°) convertida en horas de sol y ajustada a las normales 1991-2020 de {SUN['stations']} estaciones de AEMET (error medio de unas {round(SUN['loo_mae_h']['pattern_linear'])} h/año): suaviza los extremos, como la costa cantábrica o las cumbres." if SUN_PW else
       f"Las horas de sol son las normales 1991-2020 de las {SUN['stations']} estaciones de AEMET que miden insolación, interpoladas entre ellas: los valles y las nieblas locales se suavizan.") if SUN else "No hay horas de sol fiables a escala nacional, así que no hay lente de sol (dolor)."),
        "Rendimientos del juego (Comida, Producción, Oro...) son índices por percentiles construidos con datos reales: las reglas están en la sección Rendimientos del Almanaque.",
        "La cuadrícula solo cubre España: Andorra y Gibraltar se quedan fuera y Portugal y Francia salen de fondo como «Aquí hay dragones» y «Aquí hay franceses», como en los mapas antiguos. Canarias va en su recuadro aparte, como en el mapa del tiempo.",
        "Las visitas a monumentos vienen de memorias oficiales de cada institución y de años distintos; las fiestas, vinos y spots meme son listas curadas.",
    ],
    "jokes": [
        "Portugal: aquí hay dragones.",
        "Francia: aquí hay franceses. Mismo peligro, mejor queso.",
        "Sí, Teruel existe. Lo hemos comprobado con datos del INE.",
        "Ningún cuñado fue consultado para calcular las correlaciones (aunque él dice que ya lo sabía).",
        "La abuela insiste en que pongamos una lente de «¿has comido?». Seguimos buscando la fuente oficial.",
        "Si tu pueblo no tiene bar en el mapa, no es culpa del pueblo: es que nadie lo ha mapeado en OSM. Arréglalo.",
        "Kilómetro Cero = hexágono 0,0. Todo empieza en Sol, incluidos los atascos.",
    ],
    "droppedLenses": DROPPED_LENSES,
    "counts": {
        "hexágonos": N, "municipios": len(CODES), "provincias": len(PCODES), "ciudades": len(CITIES), "maravillas": len(WONDERS),
        "lentes": len(LENSES), "fuentes": len(SOURCES), "habitantes": int(round(SPAIN_POP)),
        "bares": len(OSMP["bars"]), "iglesias": len(OSMP["churches"]), "rotondas": len(OSMP["roundabouts"]),
        "castillos": len(OSMP["castles"]), "aerogeneradores": len(OSMP["windTurbines"]),
        "terremotos en tierra": int(quakesH.sum()),  # the catalogue (len(CLP["quakes"])) also has offshore and northern-Morocco quakes
        "incendios": len(CLP["fires"]),
    },
    "method": METHOD,
    "howYieldsParts": HOW_YIELDS_PARTS,
}

# ------------------------------------------------------------------ frozen ids (work/out/ids.lock.json)
# hex id = its index in grid.json and must keep its (q, r); a published wonder or city id must keep existing and keep its hex.
# New ids are appended to the lock by a build into site/data. To accept a deliberate change, edit the lock by hand.
LOCK_F = os.path.join(OUT, "ids.lock.json")
ids_now = {"hex": [[int(q), int(r)] for q, r in zip(G["q"], G["r"])],
           "wonders": {w["id"]: w["hex"] for w in WONDERS}, "cities": {c["id"]: c["hex"] for c in CITIES}}
lock_errs = []
if os.path.exists(LOCK_F):
    with open(LOCK_F, encoding="utf-8") as f:
        lock = json.load(f)
    for i, qr in enumerate(lock.get("hex", [])):
        if i >= N:
            lock_errs.append(f"hex {i} disappeared (the grid has {N})")
            break
        if ids_now["hex"][i] != qr:
            lock_errs.append(f"hex {i} moved: (q, r) {tuple(qr)} -> {tuple(ids_now['hex'][i])}")
    for kind in ("wonders", "cities"):
        for k, h in lock.get(kind, {}).items():
            if k not in ids_now[kind]:
                lock_errs.append(f"{kind[:-1]} {k} disappeared")
            elif ids_now[kind][k] != h:
                lock_errs.append(f"{kind[:-1]} {k} moved: hex {h} -> {ids_now[kind][k]}")
    if lock_errs:
        for e in lock_errs[:20]:
            log("ids.lock:", e)
        raise SystemExit(f"ids.lock: {len(lock_errs)} published id(s) disappeared or moved; nothing written ({LOCK_F})")
    lock_new = {"hex": lock.get("hex", []) + ids_now["hex"][len(lock.get("hex", [])):],
                "wonders": {**lock.get("wonders", {}), **{k: v for k, v in ids_now["wonders"].items() if k not in lock.get("wonders", {})}},
                "cities": {**lock.get("cities", {}), **{k: v for k, v in ids_now["cities"].items() if k not in lock.get("cities", {})}}}
    log(f"ids.lock: ok ({len(lock['hex'])} hexes, {len(lock['wonders'])} wonders, {len(lock['cities'])} cities locked; "
        f"new: {len(lock_new['hex']) - len(lock['hex'])} hexes, {len(lock_new['wonders']) - len(lock['wonders'])} wonders, "
        f"{len(lock_new['cities']) - len(lock['cities'])} cities)")
else:
    lock_new = ids_now
    log("ids.lock: none yet" + (", written now" if PUBLISH else " (a build into site/data writes it)"))
if PUBLISH:
    with open(LOCK_F, "w", encoding="utf-8") as f:
        json.dump({"doc": "TAIFAS frozen ids (work/scripts/join/build_site_data.py stops if one disappears or moves). hex[i] = [q, r] "
                          "of hex id i; wonders / cities: id -> hex id. Only ever append.", **lock_new}, f, ensure_ascii=False,
                  separators=(",", ":"))


# ------------------------------------------------------------------ do the source urls answer?
def check_urls(urls):
    """HTTP status of each url (HEAD, then a streamed GET where HEAD is refused); None = no answer (offline, timeout).
    A 429 (too many requests: Wikidata answers so to two at once) is asked again after a pause, not reported as broken"""
    import concurrent.futures
    import time
    import requests
    hdr = {"User-Agent": "taifas-hexmap/0.1 (educational project)"}

    def one(u):
        for k in range(3):
            try:
                r = requests.head(u, headers=hdr, timeout=30, allow_redirects=True)
                if r.status_code >= 400:  # some servers refuse HEAD: ask again with a GET (body not read)
                    r = requests.get(u, headers=hdr, timeout=30, allow_redirects=True, stream=True)
                    r.close()
                if r.status_code == 429 and k < 2:
                    time.sleep(10 * (k + 1))
                    continue
                return r.status_code
            except requests.RequestException:
                continue
        return None
    with concurrent.futures.ThreadPoolExecutor(4) as ex:
        return dict(zip(urls, ex.map(one, urls)))


url_errs = []
if not ARGS.no_url_check:
    _urls = sorted({s["url"] for s in SOURCES if s.get("url")})
    URL_STATUS = check_urls(_urls)
    with open(os.path.join(CACHE, "url_check.json"), "w", encoding="utf-8") as f:
        json.dump({"checked": datetime.datetime.now().strftime("%Y-%m-%d %H:%M"), "status": URL_STATUS}, f, ensure_ascii=False, indent=0)
    for u, st in URL_STATUS.items():
        if st is None or st == 429:  # offline, or still busy after the pauses: the page is not known to be broken
            log(f"url check: {'no answer (offline?)' if st is None else 'busy (429)'}:", u)
        elif st >= 400:
            url_errs.append(f"source url answers {st}: {u}")
    log(f"url check: {sum(1 for v in URL_STATUS.values() if v and v < 400)}/{len(_urls)} urls answer"
        f" ({len([s for s in SOURCES if s.get('url')])} sources with url)")

# ------------------------------------------------------------------ write + validate
FILES = {"hexes": hexes, "geo": geo_out, "cities": CITIES, "wonders": WONDERS, "lenses": LENSES, "advisors": ADV,
         "explorer_munis": ex_munis, "explorer_provs": ex_provs, "meta": meta}
sizes = {}
for k, v in FILES.items():
    p = os.path.join(SITE, k + ".json")
    s = json.dumps(v, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    with open(p, "w", encoding="utf-8") as f:
        f.write(s)
    sizes[k] = os.path.getsize(p)
    json.loads(open(p, encoding="utf-8").read())

errs = []
for l in LENSES:
    if l["field"] and l["field"] not in cols:
        errs.append("lens field missing " + l["key"])
for k, v in cols.items():
    if len(v) != N:
        errs.append(f"col {k} length {len(v)}")
for c in CITIES:
    if not (0 <= c["hex"] < N):
        errs.append("bad city hex " + c["id"])
for w in WONDERS:
    if not (0 <= w["hex"] < N):
        errs.append("bad wonder hex " + w["id"])
    if w["city"] and w["city"] not in CITY_BY:
        errs.append("wonder city not a city " + w["id"])
for a in ADV:
    for it in a["items"]:
        if it["hex"] is not None and not (0 <= it["hex"] < N):
            errs.append("bad advisor hex")
        if it["city"] is not None and it["city"] not in CITY_BY:
            errs.append(f"advisor city not in cities: {it['city']} ({a['key']})")
errs += url_errs
# new keys of round 2
_shorts = [w["short"] for w in WONDERS]
for w in WONDERS:
    if len(w["short"]) > SHORT_MAX or (len(w["name"]) > SHORT_MAX and w["id"] not in WONDER_SHORT):
        errs.append(f"wonder short name missing or > {SHORT_MAX}: {w['id']} {w['short']}")
    if not w["rule"]:
        errs.append("wonder without rule " + w["id"])
if len(set(_shorts)) != len(_shorts):
    errs.append("two wonders share a short name: " + repr([x for x, n in Counter(_shorts).items() if n > 1]))
for c in CITIES:
    for d in c["districts"]:
        if d.get("level") not in ("muni", "prov"):
            errs.append(f"district without level {c['id']} {d['key']}")
for it in next(a for a in ADV if a["key"] == "cunado")["items"]:
    if it.get("x") not in PF or it.get("y") not in PF or it.get("rho") is None:
        errs.append(f"cuñado pair not in explorer_provs: {it.get('x')} / {it.get('y')}")
_unit = {"prov": HPROV, "ccaa": HCCAA}
for l in LENSES:
    if not l["field"]:
        continue
    v = cols[l["field"]]
    by = {lv: defaultdict(set) for lv in _unit}
    for i in range(N):
        if v[i] is not None:
            for lv, codes in _unit.items():
                by[lv][codes[i]].add(v[i])
    flat = {lv: all(len(x) == 1 for x in d.values()) for lv, d in by.items()}
    want = {"prov": flat["prov"] and not flat["ccaa"], "ccaa": flat["ccaa"]}
    if (l["level"] in want) != (flat["prov"] or flat["ccaa"]) or (l["level"] in want and not want[l["level"]]):
        errs.append(f"lens {l['key']}: level {l['level']} but one value per province={flat['prov']}, per community={flat['ccaa']}")
    if l["year"] is None or not l.get("icon"):
        errs.append("lens without year or icon " + l["key"])
for s in SOURCES:
    for k in ("nameEs", "licenseEs", "group", "usedFor", "retrieved", "files", "bytes", "note", "curated"):
        if s.get(k) is None or (k == "group" and s[k] not in ("territorio", "gente", "economia", "clima", "osm", "curadas")):
            errs.append(f"source {s['id']} without {k}")
    if not any(s["usedFor"].values()):
        errs.append(f"source {s['id']} feeds nothing")
for k in ("roads", "rail", "ave"):  # round 3: every chain is hex ids, each one the neighbour of the one before
    for ch in geo_out.get(k, []):
        if len(ch) < 2 or not all(isinstance(h, int) and 0 <= h < N for h in ch) or not all(
                (G["q"][b] - G["q"][a], G["r"][b] - G["r"][a]) in DIRS for a, b in zip(ch, ch[1:])):
            errs.append(f"geo.{k}: chain not made of neighbouring hexes: {ch[:6]}")
            break
madrid = CITY_BY["28079"]["pop"]
if not (3.2e6 < madrid < 3.7e6):
    errs.append(f"Madrid pop {madrid}")
if not (47e6 < SPAIN_POP < 50e6):
    errs.append(f"Spain pop {SPAIN_POP}")
if not (47e6 < sum(cols["pop"]) < 50e6):
    errs.append(f"hex pop sum {sum(cols['pop'])}")
total = sum(sizes.values())
print("\n=== VALIDATION ===")
print("files:", ", ".join(f"{k}.json {v / 1e6:.2f} MB" for k, v in sizes.items()), f"| total {total / 1e6:.2f} MB")
print(f"hexes {N}, hex cols {len(cols)}, cities {len(CITIES)} (tiers {dict(Counter(c['tier'] for c in CITIES))}), wonders {len(WONDERS)}, lenses {len(LENSES)} "
      f"(meme {sum(1 for l in LENSES if l['group'] == 'meme')}), advisors {len(ADV)} ({[len(a['items']) for a in ADV]})")
print(f"Madrid pop {madrid:,}; Spain {SPAIN_POP:,.0f}; hex pop sum {sum(cols['pop']):,}; Barcelona {CITY_BY['08019']['pop']:,}")
print(f"cities with epithet {sum(1 for c in CITIES if c['epithet'])}, districts avg {np.mean([len(c['districts']) for c in CITIES]):.1f}")
for l in LENSES:
    if l["field"]:
        v = np.array([x for x in cols[l["field"]] if x is not None], float)
        print(f"  lens {l['key']:12s} {l['field']:15s} n={len(v):5d} min={v.min():.4g} med={np.median(v):.4g} max={v.max():.4g}")
if total > 12e6:
    errs.append(f"total size {total / 1e6:.1f} MB > 12 MB")
print("ERRORS:", errs if errs else "none")
with open(os.path.join(CACHE, "build_log.txt"), "w", encoding="utf-8") as f:
    f.write("\n".join(LOG + ["ERRORS: " + repr(errs)]))
if errs:  # the files are written (validation reads them): a non-zero exit says do not publish them as they are
    sys.exit(1)
