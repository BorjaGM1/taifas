"""Stage 4: rivers (Natural Earth 10m + Europe supplement), neighbour countries (NE 50m + es-atlas
Gibraltar), sea labels and province label points. Writes cache/s4.pkl (everything projected, Canarias
already shifted where relevant)."""
import json
import os
import pickle
import sys

import numpy as np
import shapely
from shapely.geometry import shape
from shapely.ops import polylabel
from shapely.strtree import STRtree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import CACHE, R, RAW, fwd, hex_polygon, project_geom

d = pickle.load(open(os.path.join(CACHE, "s1.pkl"), "rb"))
L, CAN = d["L"], d["CAN"]
cx, cy = d["cx"][L], d["cy"][L]
can = CAN[L]
dq, dr, sdx, sdy = d["shift"]
union = d["union"]

# ---------------- rivers ----------------
FIX = {"Mio": "Miño", "Minho": "Miño", "Zncara": "Záncara", "Tejo": "Tajo", "Garonne": "Garona", "Guadiana Menor": "Guadiana Menor"}
box = shapely.box(-10.0, 35.5, 4.5, 44.0)
clip = shapely.buffer(union, 1500)
lines = {}
for fn in ("ne_10m_rivers.geojson", "ne_10m_rivers_europe.geojson"):
    for f in json.load(open(os.path.join(RAW, fn)))["features"]:
        if not f["geometry"]:
            continue
        g = shape(f["geometry"])
        if not g.intersects(box):
            continue
        p = f["properties"]
        name = p.get("name")
        if not name:
            continue
        name = FIX.get(name, name)
        if name == "Alagón" and g.centroid.y > 41.5:
            name = "Aragón"  # NE mislabels the Aragón (Navarra) as Alagón; name_es says Aragón
        gp = shapely.intersection(project_geom(g), clip)
        if gp.is_empty:
            continue
        segs = [gp] if gp.geom_type == "LineString" else [s for s in getattr(gp, "geoms", []) if s.geom_type == "LineString"]
        for s in segs:
            s = s.simplify(500)
            if s.length > 3000:
                lines.setdefault(name, []).append(s)
rivers = [{"name": n, "lines": [[[round(x), round(y)] for x, y in s.coords] for s in segs]}
          for n, segs in sorted(lines.items(), key=lambda kv: -sum(s.length for s in kv[1]))]
print("rivers", len(rivers), [(r["name"], len(r["lines"])) for r in rivers])
allrl = [s for segs in lines.values() for s in segs]
hexes = np.array([hex_polygon(a, b) for a, b in zip(cx, cy)])
rt = STRtree(allrl)
hit = np.unique(rt.query(hexes, predicate="intersects")[0])
river = np.zeros(len(L), np.int8)
river[hit] = 1
print("river hexes", river.sum())

# ---------------- Canarias inset box ----------------
ccx, ccy = cx[can] + sdx, cy[can] + sdy
M = 15000
inset_box = [round(ccx.min() - R - M), round(ccy.min() - R - M), round(ccx.max() + R + M), round(ccy.max() + R + M)]
print("inset box", inset_box)

# ---------------- neighbours ----------------
pen = ~can
frame = shapely.box(cx[pen].min() - 160e3, min(cy[pen].min(), inset_box[1]) - 80e3,
                    cx[pen].max() + 160e3, cy[pen].max() + 120e3)
frame = shapely.union_all([frame, shapely.box(inset_box[0] - 60e3, inset_box[1] - 60e3, inset_box[2], inset_box[3])])
frame = shapely.box(*frame.bounds)
LABELS = {"Portugal": "Aquí hay dragones", "France": "Aquí hay franceses",
          "Andorra": "Andorra (de compras)", "Morocco": "Marruecos", "Algeria": "Argelia",
          "Gibraltar": "Gibraltar (Reino Unido)"}
ESNAME = {"Portugal": "Portugal", "France": "Francia", "Andorra": "Andorra", "Morocco": "Marruecos",
          "Algeria": "Argelia", "Gibraltar": "Gibraltar"}
ibox = shapely.box(*inset_box)
neighbors = []
for k in ("Portugal", "France", "Andorra", "Morocco", "Algeria", "Gibraltar"):
    g = d["neigh_p"][k]
    g = shapely.intersection(g, frame).difference(ibox)
    g = g.simplify(1000 if k != "Gibraltar" else 50)
    if g.is_empty:
        continue
    polys = [g] if g.geom_type == "Polygon" else [p for p in getattr(g, "geoms", []) if p.geom_type == "Polygon"]
    rings = []
    for p in polys:
        if p.area < 1e6 and k != "Gibraltar":
            continue
        rings.append([[round(x), round(y)] for x, y in p.exterior.coords])
        rings += [[[round(x), round(y)] for x, y in h.coords] for h in p.interiors]
    neighbors.append({"name": ESNAME[k], "label": LABELS[k], "rings": rings})
print("neighbors", [(n["name"], len(n["rings"]), sum(len(r) for r in n["rings"])) for n in neighbors])

# ---------------- labels ----------------
SEA = [("Mar Cantábrico", -4.6, 44.2), ("Océano Atlántico", -11.3, 42.6), ("Mar Mediterráneo", 5.2, 38.6),
       ("Mar de Alborán", -3.6, 36.1), ("Mar Balear", 1.6, 40.3)]
landall = shapely.union_all([union] + [v for v in d["neigh_p"].values()])
seaLabels = []
for t, lo, la in SEA:
    x, y = fwd(lo, la)
    pt = shapely.Point(x, y)
    if landall.contains(pt) or ibox.contains(pt) or not frame.contains(pt):
        print("WARN sea label on land/inset/outside", t)
        continue
    seaLabels.append({"text": t, "x": round(x), "y": round(y)})
seaLabels.append({"text": "Océano Atlántico", "x": round((inset_box[0] + inset_box[2]) / 2),
                  "y": round(inset_box[1] - 30e3), "inset": "canarias"})
provLabels = []
for (code, name), g in zip(d["provs"], d["prov_geoms"]):
    if code == "54":
        continue
    parts = [g] if g.geom_type == "Polygon" else list(g.geoms)
    big = max(parts, key=lambda p: p.area)
    p = polylabel(big, tolerance=500)
    x, y = p.x, p.y
    if code in ("35", "38"):
        x, y = x + sdx, y + sdy
    provLabels.append({"prov": code, "name": name, "x": round(x), "y": round(y)})
print("provLabels", len(provLabels))
pickle.dump(dict(rivers=rivers, river=river, neighbors=neighbors, seaLabels=seaLabels, provLabels=provLabels,
                 inset_box=inset_box, frame=[round(v) for v in frame.bounds]), open(os.path.join(CACHE, "s4.pkl"), "wb"))
# clearance check for the inset box
for k in ("Portugal", "Morocco"):
    print("inset clearance to", k, round(ibox.distance(d["neigh_p"][k]) / 1000, 1), "km")
print("inset clearance to Spain", round(ibox.distance(shapely.difference(union, shapely.box(1e6, 0, 2.3e6, 1.3e6))) / 1000, 1), "km")
