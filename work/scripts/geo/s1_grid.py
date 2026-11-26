"""Stage 1: municipalities -> projected shapes, hex lattice, land test, dominant muni, weights,
coast flag, island forcing, Canarias inset shift. Writes cache/s1.pkl"""
import json
import os
import pickle
import sys

import numpy as np
import shapely
from shapely.strtree import STRtree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (CACHE, HEX_AREA, PROV_CCAA, R, RAW, SQ3, fwd, hex_center, hex_polygon,
                    inv, project_geom, sub_offsets, topo_decode, xy_to_axial)

src = os.path.join(RAW, "es_municipalities.json")
munis = topo_decode(src, "municipalities")
provs = topo_decode(src, "provinces")
ccaas = topo_decode(src, "autonomous_regions")
print("munis", len(munis), "provs", len(provs), "ccaas", len(ccaas))

codes = [m[0].zfill(5) for m in munis]
names = [m[1] for m in munis]
geoms_ll = [m[2] for m in munis]
geoms = [project_geom(g) for g in geoms_ll]
is_real = np.array([c[:2] not in ("53", "54") for c in codes])  # 53xxx = condominios, 54 = Gibraltar
is_spain = np.array([c[:2] != "54" for c in codes])
is_can = np.array([c[:2] in ("35", "38") for c in codes])
for must in ("51001", "52001", "28079", "35016", "38038", "07040", "15078"):
    assert must in codes, must
print("real munis", is_real.sum(), "condominios", (np.array([c[:2] for c in codes]) == "53").sum())

tree = STRtree(geoms)

# ---------------- candidate lattice ----------------
def candidates(mask):
    b = shapely.bounds(np.array(geoms)[mask])
    minx, miny = b[:, 0].min() - 2 * R, b[:, 1].min() - 2 * R
    maxx, maxy = b[:, 2].max() + 2 * R, b[:, 3].max() + 2 * R
    corners_q, corners_r = xy_to_axial([minx, maxx, minx, maxx], [miny, miny, maxy, maxy])
    qs = np.arange(corners_q.min() - 2, corners_q.max() + 3)
    rs = np.arange(corners_r.min() - 1, corners_r.max() + 2)
    Q, Rr = np.meshgrid(qs, rs)
    Q, Rr = Q.ravel(), Rr.ravel()
    cx, cy = hex_center(Q, Rr)
    keep = (cx > minx) & (cx < maxx) & (cy > miny) & (cy < maxy)
    return Q[keep], Rr[keep]

q1, r1 = candidates(is_spain & ~is_can)
q2, r2 = candidates(is_can)
Q = np.concatenate([q1, q2])
Rr = np.concatenate([r1, r2])
CAN = np.concatenate([np.zeros(len(q1), bool), np.ones(len(q2), bool)])
cx, cy = hex_center(Q, Rr)
hexes = np.array([hex_polygon(a, b) for a, b in zip(cx, cy)])
print("candidate hexes", len(Q))

# hex <-> muni area intersections
hi, mi = tree.query(hexes, predicate="intersects")
inter = shapely.area(shapely.intersection(hexes[hi], np.array(geoms)[mi]))
ok = inter > 0
hi, mi, inter = hi[ok], mi[ok], inter[ok]
print("pairs", len(hi))

# 19 sample points per hex
off19 = sub_offsets(2, 2000.0)
px = (cx[:, None] + off19[None, :, 0]).ravel()
py = (cy[:, None] + off19[None, :, 1]).ravel()
pts = shapely.points(px, py)
pi, pm = tree.query(pts, predicate="intersects")
pt_in = np.zeros(len(pts), bool)
pt_in[pi[is_spain[pm]]] = True
land_frac = pt_in.reshape(len(Q), 19).mean(1)
land = land_frac >= 0.4 - 1e-9
has_spain_area = np.zeros(len(Q), bool)
has_spain_area[hi[is_spain[mi]]] = True
land &= has_spain_area
print("land hexes by 40% rule", land.sum())

# ---------------- force islands / exclaves ----------------
union = shapely.union_all(np.array(geoms)[is_spain])
parts = list(union.geoms) if union.geom_type == "MultiPolygon" else [union]
parts = [p for p in parts if p.area >= 0.05e6]
hex_tree = STRtree(hexes)
forced = []
for p in parts:
    hh = hex_tree.query(p, predicate="intersects")
    if land[hh].any():
        continue
    a = shapely.area(shapely.intersection(hexes[hh], p))
    best = hh[np.argmax(a)]
    land[best] = True
    lo, la = inv(*p.representative_point().coords[0])
    forced.append((int(best), round(p.area / 1e6, 2), round(lo, 3), round(la, 3)))
print("forced island/exclave hexes", len(forced), forced)

# ---------------- dominant muni per hex (real munis by area) ----------------
nH = len(Q)
dom = -np.ones(nH, int)
best_a = np.zeros(nH)
for h, m, a in zip(hi, mi, inter):
    if is_real[m] and a > best_a[h]:
        best_a[h] = a
        dom[h] = m
# hexes whose only Spanish land is a condominio: nearest real muni
cent_pts = shapely.points(cx, cy)
real_idx = np.where(is_real)[0]
real_tree = STRtree(np.array(geoms)[real_idx])
for h in np.where(land & (dom < 0))[0]:
    dom[h] = real_idx[real_tree.nearest(cent_pts[h])]

# ---------------- coast (sea polygon area within hex) ----------------
ne = json.load(open(os.path.join(RAW, "ne_50m_admin0.geojson")))
neigh_ll = {}
for f in ne["features"]:
    nm = f["properties"]["ADMIN"]
    if nm in ("Portugal", "France", "Andorra", "Morocco", "Algeria", "Western Sahara"):
        neigh_ll[nm] = shapely.geometry.shape(f["geometry"])
gib = [g for c, n, g in munis if c.startswith("54")][0]
neigh_ll["Gibraltar"] = gib
# clip to a lon/lat frame before projecting (Algeria/Morocco are big)
frame_ll = shapely.box(-19.5, 26.5, 6.5, 45.5)
neigh_p = {k: project_geom(shapely.intersection(v, frame_ll)) for k, v in neigh_ll.items()}
neigh_buf = shapely.union_all([shapely.buffer(v, 5000) for k, v in neigh_p.items() if k != "Gibraltar"]
                              + [neigh_p["Gibraltar"]])
spain_area = np.bincount(hi[is_spain[mi]], weights=inter[is_spain[mi]], minlength=nH)
nb_area = np.zeros(nH)
nbh = STRtree([neigh_buf]).query(hexes, predicate="intersects")[0]
nb_area[nbh] = shapely.area(shapely.intersection(hexes[nbh], neigh_buf))
# overlap between buffered neighbours and spanish munis would double count; subtract it
ov = np.zeros(nH)
if len(nbh):
    sp_un_parts = shapely.intersection(hexes[nbh], union)
    ov[nbh] = shapely.area(shapely.intersection(sp_un_parts, neigh_buf))
sea_area = HEX_AREA - (spain_area + nb_area - ov)
# coast = real sea inside the hex, or a neighbouring non-land hex that is mostly sea
key = {(int(a), int(b)): i for i, (a, b) in enumerate(zip(Q, Rr))}
NB = [(1, 0), (1, -1), (0, -1), (-1, 0), (-1, 1), (0, 1)]
coast = land & (sea_area > 1.0e6)
for h in np.where(land)[0]:
    if coast[h]:
        continue
    for a, b in NB:
        j = key.get((int(Q[h]) + a, int(Rr[h]) + b))
        if j is None or (not land[j] and sea_area[j] > 0.3 * HEX_AREA):
            coast[h] = True
            break
print("coast hexes", coast.sum())

# ---------------- keep land, order ids ----------------
L = np.where(land)[0]
order = np.lexsort((Q[L], -Rr[L]))  # north to south, west to east
L = L[order]
newid = -np.ones(nH, int)
newid[L] = np.arange(len(L))
print("FINAL land hexes", len(L), "canarias", CAN[L].sum())

# ---------------- Canarias inset shift ----------------
# target: centre of Canarias hex bbox at (2522 km, 1590 km) in EPSG:3035 -> Gulf of Cadiz, SW of Huelva,
# south of the Algarve and west of the Atlantic coast of Morocco.
cl = L[CAN[L]]
bx = (cx[cl].min() + cx[cl].max()) / 2
by = (cy[cl].min() + cy[cl].max()) / 2
dxw, dyw = 2522e3 - bx, 1590e3 - by
dr = int(round(dyw / (1.5 * R)))
dq = int(round((dxw - R * SQ3 * dr / 2) / (R * SQ3)))
sdx, sdy = R * SQ3 * (dq + dr / 2), 1.5 * R * dr
print("canarias shift dq,dr", dq, dr, "dx,dy", sdx, sdy)

# weights: muni -> land hexes by area
weights = {}
Lset = set(L.tolist())
for h, m, a in zip(hi, mi, inter):
    if is_real[m] and h in Lset:
        weights.setdefault(m, []).append((h, a))

data = dict(codes=codes, names=names, geoms=geoms, geoms_ll=geoms_ll, is_real=is_real, is_spain=is_spain,
            is_can=is_can, Q=Q, Rr=Rr, CAN=CAN, cx=cx, cy=cy, land=land, land_frac=land_frac, dom=dom,
            coast=coast, L=L, newid=newid, shift=(dq, dr, sdx, sdy), weights=weights, forced=forced,
            provs=[(c, n) for c, n, g in provs], prov_geoms=[project_geom(g) for c, n, g in provs],
            ccaas=[(c, n) for c, n, g in ccaas], neigh_p=neigh_p, union=union, sea_area=sea_area,
            spain_area=spain_area)
pickle.dump(data, open(os.path.join(CACHE, "s1.pkl"), "wb"))
print("saved")
