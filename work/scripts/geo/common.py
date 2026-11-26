"""Shared helpers for the geo build (agent `geo`). Not imported by other agents; use geo.py."""
import json
import math
import os
import time

import numpy as np
import requests
import shapely
from pyproj import Transformer
from shapely.geometry import MultiPolygon, Polygon

WORK = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(WORK, "raw", "geo")
CACHE = os.path.join(RAW, "cache")
OUT = os.path.join(WORK, "out")
os.makedirs(CACHE, exist_ok=True)
os.makedirs(OUT, exist_ok=True)

UA = {"User-Agent": "taifas-hexmap/0.1 (educational project)"}
R = 5773.5
SQ3 = math.sqrt(3.0)
HEX_AREA = 1.5 * SQ3 * R * R  # m2

T_FWD = Transformer.from_crs(4326, 3035, always_xy=True)
T_INV = Transformer.from_crs(3035, 4326, always_xy=True)

# Lattice origin: Kilómetro Cero, Puerta del Sol (Madrid) is the centre of hex (0, 0).
SOL_LON, SOL_LAT = -3.703582, 40.416705
X0, Y0 = (round(v, 1) for v in T_FWD.transform(SOL_LON, SOL_LAT))

# INE province -> CCAA (official INE codes)
PROV_CCAA = {
    "04": "01", "11": "01", "14": "01", "18": "01", "21": "01", "23": "01", "29": "01", "41": "01",
    "22": "02", "44": "02", "50": "02", "33": "03", "07": "04", "35": "05", "38": "05", "39": "06",
    "05": "07", "09": "07", "24": "07", "34": "07", "37": "07", "40": "07", "42": "07", "47": "07",
    "49": "07", "02": "08", "13": "08", "16": "08", "19": "08", "45": "08", "08": "09", "17": "09",
    "25": "09", "43": "09", "03": "10", "12": "10", "46": "10", "06": "11", "10": "11", "15": "12",
    "27": "12", "32": "12", "36": "12", "28": "13", "30": "14", "31": "15", "01": "16", "20": "16",
    "48": "16", "26": "17", "51": "18", "52": "19",
}


def get(url, path, timeout=60, tries=4, params=None):
    """Download with cache + retries. Returns path or None."""
    if os.path.exists(path) and os.path.getsize(path) > 0:
        return path
    os.makedirs(os.path.dirname(path), exist_ok=True)
    for i in range(tries):
        try:
            r = requests.get(url, headers=UA, timeout=timeout, params=params)
            if r.status_code == 200 and r.content:
                with open(path + ".part", "wb") as f:
                    f.write(r.content)
                os.replace(path + ".part", path)
                return path
            if r.status_code == 404:
                return None
        except requests.RequestException:
            pass
        time.sleep(2 * (i + 1))
    return None


def fwd(lon, lat):
    return T_FWD.transform(lon, lat)


def inv(x, y):
    return T_INV.transform(x, y)


# ---------------- hex math (pointy-top axial) ----------------
def hex_center(q, r):
    q = np.asarray(q, float)
    r = np.asarray(r, float)
    return X0 + R * SQ3 * (q + r / 2.0), Y0 + 1.5 * R * r


def xy_to_axial(x, y):
    x = np.asarray(x, float) - X0
    y = np.asarray(y, float) - Y0
    rf = y / (1.5 * R)
    qf = x / (R * SQ3) - rf / 2.0
    sf = -qf - rf
    q = np.round(qf)
    r = np.round(rf)
    s = np.round(sf)
    dq, dr, ds = np.abs(q - qf), np.abs(r - rf), np.abs(s - sf)
    fixq = (dq > dr) & (dq > ds)
    fixr = (~fixq) & (dr > ds)
    q = np.where(fixq, -r - s, q)
    r = np.where(fixr, -q - s, r)
    return q.astype(np.int64), r.astype(np.int64)


def hex_polygon(cx, cy, scale=1.0):
    ang = np.radians(30 + 60 * np.arange(6))
    return Polygon(list(zip(cx + scale * R * np.cos(ang), cy + scale * R * np.sin(ang))))


def sub_offsets(radius, spacing):
    """Points of a small pointy hex sub-lattice: 1+3n(n+1) points (radius 2 -> 19, 4 -> 61)."""
    pts = []
    for i in range(-radius, radius + 1):
        for j in range(-radius, radius + 1):
            if abs(i + j) <= radius:
                pts.append((spacing * (i + j / 2.0), spacing * SQ3 / 2.0 * j))
    return np.array(pts)


# ---------------- TopoJSON decoder ----------------
def topo_decode(path, obj):
    t = json.load(open(path))
    sx, sy = t["transform"]["scale"]
    tx, ty = t["transform"]["translate"]
    arcs = []
    for a in t["arcs"]:
        a = np.cumsum(np.array(a, dtype=np.int64), axis=0)
        arcs.append(np.column_stack([a[:, 0] * sx + tx, a[:, 1] * sy + ty]))

    def arc(i):
        return arcs[i] if i >= 0 else arcs[~i][::-1]

    def ring(idx):
        parts = [arc(i) for i in idx]
        pts = [parts[0]] + [p[1:] for p in parts[1:]]
        return np.vstack(pts)

    def poly(rings):
        rs = [ring(r) for r in rings]
        rs = [r for r in rs if len(r) >= 4]
        if not rs:
            return None
        return Polygon(rs[0], rs[1:])

    out = []
    for g in t["objects"][obj]["geometries"]:
        if g["type"] == "Polygon":
            p = poly(g["arcs"])
            geom = p
        elif g["type"] == "MultiPolygon":
            ps = [poly(a) for a in g["arcs"]]
            ps = [p for p in ps if p is not None]
            geom = MultiPolygon(ps) if ps else None
        else:
            geom = None
        if geom is None or geom.is_empty:
            # collapsed by the 1e4 quantization of es-atlas: keep a point at the mean of its arc vertices
            idx = [i for rr in (g["arcs"] if g["type"] == "Polygon" else [r for p in g["arcs"] for r in p])
                   for i in rr]
            if idx:
                allp = np.vstack([arc(i) for i in idx])
                geom = shapely.Point(allp.mean(0))
        if geom is not None and not geom.is_valid:
            geom = shapely.make_valid(geom)
        out.append((str(g.get("id")), (g.get("properties") or {}).get("name"), geom))
    return out


def project_geom(geom):
    g = shapely.transform(geom, lambda c: np.column_stack(T_FWD.transform(c[:, 0], c[:, 1])))
    if not g.is_valid:
        g = shapely.make_valid(g)
        if g.geom_type == "GeometryCollection":
            polys = [p for p in g.geoms if p.geom_type in ("Polygon", "MultiPolygon")]
            g = shapely.union_all(polys) if polys else g
    return g
