"""Stage 5: assemble work/out/grid.json, munis.json, muni_hex_weights.json, geo_layers.json, geo.json/md
report and grid_preview.png."""
import json
import os
import pickle
import sys

import numpy as np
import shapely
from shapely.strtree import STRtree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import CACHE, OUT, PROV_CCAA, R, SQ3, X0, Y0, inv

d = pickle.load(open(os.path.join(CACHE, "s1.pkl"), "rb"))
e = pickle.load(open(os.path.join(CACHE, "s2.pkl"), "rb"))
lay = pickle.load(open(os.path.join(CACHE, "s4.pkl"), "rb"))
s3p = os.path.join(CACHE, "s3.pkl")
clc = pickle.load(open(s3p, "rb")) if os.path.exists(s3p) else None

L, CAN = d["L"], d["CAN"]
n = len(L)
dq, dr, sdx, sdy = d["shift"]
can = CAN[L]
cx, cy = d["cx"][L], d["cy"][L]
q, r = d["Q"][L].copy(), d["Rr"][L].copy()
lon, lat = inv(cx, cy)
q[can] += dq
r[can] += dr
x = cx + np.where(can, sdx, 0.0)
y = cy + np.where(can, sdy, 0.0)
codes, names = d["codes"], d["names"]
dom = d["dom"][L]
muni = [codes[m] for m in dom]
muniName = [names[m] for m in dom]
prov = [c[:2] for c in muni]
ccaa = [PROV_CCAA[p] for p in prov]

# ---------------- terrain ----------------
TERRAIN = ["llanura", "colinas", "montaña", "alta montaña"]
mean, mx, mn = e["mean"], e["max"], e["min"]
relief = mx - mn
terrain = np.zeros(n, int)
terrain[(relief >= 250) | (mean >= 1000)] = 1
terrain[(relief >= 600) | (mean >= 1350)] = 2
terrain[(mx >= 2200) | (mean >= 1750)] = 3
print("terrain counts", {t: int((terrain == i).sum()) for i, t in enumerate(TERRAIN)})

# ---------------- cover ----------------
COVER = ["cultivo", "olivar y viñedo", "dehesa", "pradera", "bosque", "matorral", "desierto", "urbano",
         "humedal", "nieve y roca"]
CLC2COVER = {}
for c in (111, 112, 121, 122, 123, 124, 131, 132, 133, 141, 142):
    CLC2COVER[c] = "urbano"
for c in (211, 212, 213, 222, 241, 242, 243):
    CLC2COVER[c] = "cultivo"
for c in (221, 223):
    CLC2COVER[c] = "olivar y viñedo"
CLC2COVER[244] = "dehesa"
for c in (231, 321):
    CLC2COVER[c] = "pradera"
for c in (311, 312, 313):
    CLC2COVER[c] = "bosque"
for c in (322, 323, 324, 334):
    CLC2COVER[c] = "matorral"
for c in (331, 333):
    CLC2COVER[c] = "desierto"
for c in (332, 335):
    CLC2COVER[c] = "nieve y roca"
for c in (411, 412, 421, 422, 423, 511, 512, 521, 522):
    CLC2COVER[c] = "humedal"
cover = np.full(n, -1)
coverShare = np.zeros(n)
clc_dom = [None] * n
notes = []
if clc is not None:
    H = clc["hist"].astype(float)
    ccodes = list(clc["codes"])
    H[:, ccodes.index(523)] = 0  # open sea is not land cover
    agg = np.zeros((n, len(COVER)))
    for j, c in enumerate(ccodes):
        if c in CLC2COVER:
            agg[:, COVER.index(CLC2COVER[c])] += H[:, j]
    tot = agg.sum(1)
    has = tot > 0
    cover[has] = agg[has].argmax(1)
    coverShare[has] = agg[has].max(1) / tot[has]
    for i in np.where(has)[0]:
        clc_dom[i] = int(ccodes[int(H[i].argmax())])
    nod = int((~has).sum())
    if nod:
        notes.append(f"{nod} hexes without CORINE pixels: cover from elevation heuristic")
    if clc["failed"]:
        notes.append(f"CORINE WMS tiles failed: {clc['failed']}")
else:
    notes.append("CORINE unreachable: cover from elevation heuristic for all hexes")
# heuristic fallback (documented): high & rugged -> nieve y roca / bosque, else cultivo
miss = cover < 0
cover[miss & (mx >= 2500)] = COVER.index("nieve y roca")
cover[miss & (cover < 0) & (terrain >= 2)] = COVER.index("bosque")
cover[miss & (cover < 0)] = COVER.index("cultivo")
print("cover counts", {t: int((cover == i).sum()) for i, t in enumerate(COVER)})

# ---------------- grid.json ----------------
river = lay["river"]
coast = d["coast"][L].astype(int)
bbox = [round(float(x.min() - R)), round(float(y.min() - R)), round(float(x.max() + R)), round(float(y.max() + R))]
insets = [{"id": "canarias", "label": "Canarias", "box": lay["inset_box"],
           "shift": {"dq": int(dq), "dr": int(dr), "dx": round(float(sdx), 3), "dy": round(float(sdy), 3)}}]
# alias: partial-land candidate hexes (Spanish land >= 3% of the hex but below the 40% rule) point to an
# adjacent land hex, so coastal/border towns don't fall into the sea. True open sea stays None.
NB = [(1, 0), (1, -1), (0, -1), (-1, 0), (-1, 1), (0, 1)]
Qa, Ra = d["Q"], d["Rr"]
newid = d["newid"]
ckey = {(int(a), int(b)): i for i, (a, b) in enumerate(zip(Qa, Ra))}
alias = []
for h in np.where(~d["land"] & (d["spain_area"] >= 0.03 * 1.5 * SQ3 * R * R))[0]:
    best, bscore = None, None
    for ring in (1, 2):
        cands = set()
        for a in range(-ring, ring + 1):
            for b in range(-ring, ring + 1):
                if max(abs(a), abs(b), abs(a + b)) == ring:
                    j = ckey.get((int(Qa[h]) + a, int(Ra[h]) + b))
                    if j is not None and d["land"][j]:
                        cands.add(j)
        for j in cands:
            score = (d["dom"][j] == d["dom"][h], d["land_frac"][j])
            if bscore is None or score > bscore:
                best, bscore = j, score
        if best is not None:
            break
    if best is not None:
        sq = int(Qa[h]) + (dq if CAN[h] else 0)
        sr = int(Ra[h]) + (dr if CAN[h] else 0)
        alias.append([sq, sr, int(newid[best])])
print("alias hexes", len(alias))
rnd = lambda a, k=0: [round(float(v), k) if k else int(round(float(v))) for v in a]
grid = {
    "format": "columnar; cols[k][i] is field k of hex i (i == id)",
    "hexR": R, "orient": "pointy", "crs": "EPSG:3035", "x0": X0, "y0": Y0,
    "lattice": "x = x0 + R*sqrt(3)*(q + r/2); y = y0 + 1.5*R*r; (0,0) = Kilómetro Cero, Puerta del Sol",
    "n": n, "bbox": bbox, "insets": insets,
    "alias": alias,
    "aliasDoc": "[q, r, id]: non-land lattice cells with >=3% Spanish land that lonlat_to_hex maps to land hex id",
    "enums": {"terrain": TERRAIN, "cover": COVER},
    "cols": {
        "id": list(range(n)), "q": [int(v) for v in q], "r": [int(v) for v in r],
        "x": rnd(x), "y": rnd(y), "lon": rnd(lon, 4), "lat": rnd(lat, 4), "inset": [int(v) for v in can],
        "muni": muni, "muniName": muniName, "prov": prov, "ccaa": ccaa,
        "landFrac": rnd(d["land_frac"][L], 2), "coast": [int(v) for v in coast], "river": [int(v) for v in river],
        "elev": rnd(mean), "elevMax": rnd(mx), "elevMin": rnd(mn), "relief": rnd(relief),
        "terrain": [int(v) for v in terrain], "cover": [int(v) for v in cover],
        "coverShare": rnd(coverShare, 2), "clc": clc_dom,
    },
    "sources": [
        {"id": "es_atlas", "name": "es-atlas 0.6.0 (municipios, provincias, CCAA; IGN/CNIG lindes)", "publisher": "es-atlas / IGN",
         "url": "https://unpkg.com/es-atlas@0.6.0/es/municipalities.json", "license": "ISC (data CC BY 4.0 IGN)", "year": 2019},
        {"id": "terrarium", "name": "Terrain Tiles (Terrarium, z9)", "publisher": "AWS Open Data / Mapzen",
         "url": "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/", "license": "various open (see Mapzen attribution)", "year": 2017},
        {"id": "clc2018", "name": "CORINE Land Cover 2018 (vía WMS INSPIRE Ocupación del Suelo IGN)", "publisher": "EEA Copernicus / IGN-CNIG",
         "url": "https://servicios.idee.es/wms-inspire/ocupacion-suelo", "license": "CC BY 4.0 (scne.es)", "year": 2018},
        {"id": "ne_rivers", "name": "Natural Earth 10m rivers + Europe supplement", "publisher": "Natural Earth",
         "url": "https://github.com/nvkelso/natural-earth-vector", "license": "Public domain", "year": 2023},
    ],
    "notes": notes + [
        "elev/elevMax/elevMin: z9 Terrarium (~240 m px) sampled at 61 points per hex, Spanish land only, sea clamped to 0",
        "terrain: alta montaña if elevMax>=2200 or mean>=1750; montaña if relief>=600 or mean>=1350; colinas if relief>=250 or mean>=1000; else llanura",
        "cover: CLC 221/223 -> olivar y viñedo, 244 -> dehesa, 222 (frutales) -> cultivo, 231/321 -> pradera, 322/323/324/334 -> matorral, 331/333 -> desierto, 332/335 -> nieve y roca",
    ],
}
json.dump(grid, open(os.path.join(OUT, "grid.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))

# ---------------- muni weights + munis.json ----------------
geoms = d["geoms"]
is_real = d["is_real"]
cent_tree = STRtree(shapely.points(cx, cy))
key = {(int(a), int(b)): i for i, (a, b) in enumerate(zip(d["Q"][L], d["Rr"][L]))}  # unshifted q,r -> id
from common import xy_to_axial

weights = {}
munis = {}
nfallback = 0
for m in np.where(is_real)[0]:
    code = codes[m]
    g = geoms[m]
    rp = g.representative_point() if g.geom_type != "Point" else g
    lst = d["weights"].get(m, [])
    tot = sum(a for h, a in lst)
    if tot > 0:
        w = sorted(((int(newid[h]), a / tot) for h, a in lst), key=lambda t: -t[1])
        w = [(h, v) for h, v in w if v >= 0.001] or w[:1]
        s = sum(v for h, v in w)
        w = [[h, round(v / s, 4)] for h, v in w]
        w[0][1] = round(1.0 - sum(v for h, v in w[1:]), 4)
    else:
        nfallback += 1
        qq, rr = xy_to_axial(rp.x, rp.y)
        h = key.get((int(qq), int(rr)))
        if h is None:
            h = int(cent_tree.nearest(rp))
        w = [[int(h), 1.0]]
    weights[code] = w
    rx, ry = rp.x, rp.y
    lo, la = inv(rx, ry)
    if d["is_can"][m]:
        rx, ry = rx + sdx, ry + sdy
    area = g.area / 1e6 if g.geom_type != "Point" else None
    munis[code] = {"name": names[m], "prov": code[:2], "ccaa": PROV_CCAA[code[:2]],
                   "area_km2": None if area is None else round(area, 2), "lon": round(lo, 5), "lat": round(la, 5),
                   "x": round(rx), "y": round(ry), "hex": w[0][0]}
print("munis", len(munis), "fallback (rep point / nearest)", nfallback,
      "collapsed (no area)", sum(1 for v in munis.values() if v["area_km2"] is None))
provs = {c: nm for c, nm in d["provs"] if c != "54"}
ccaas = {c: nm for c, nm in d["ccaas"] if c != "20"}
json.dump({"munis": munis, "provs": dict(sorted(provs.items())), "ccaas": dict(sorted(ccaas.items())),
           "notes": ["area_km2 computed from es-atlas geometry (quantized 1e4) in EPSG:3035 (equal-area); approximate",
                     "area_km2 null: municipality polygon collapsed by the es-atlas quantization; located at its vertex mean",
                     "53xxx condominios (shared lands) are counted as land but are not municipalities"]},
          open(os.path.join(OUT, "munis.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
json.dump(weights, open(os.path.join(OUT, "muni_hex_weights.json"), "w"), separators=(",", ":"))

# ---------------- geo_layers.json ----------------
json.dump({"neighbors": lay["neighbors"], "rivers": lay["rivers"], "seaLabels": lay["seaLabels"],
           "provLabels": lay["provLabels"], "insets": insets, "frame": lay["frame"]},
          open(os.path.join(OUT, "geo_layers.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
pickle.dump(dict(terrain=terrain, cover=cover, x=x, y=y, can=can), open(os.path.join(CACHE, "s5.pkl"), "wb"))
print("written; n =", n, "bbox", bbox, "coast", int(coast.sum()), "river", int(river.sum()))
