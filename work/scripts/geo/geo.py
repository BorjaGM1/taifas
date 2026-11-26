"""TAIFAS geo module (owned by agent `geo`). Import from other scripts with:

    import sys; sys.path.insert(0, "<ROOT>/work/scripts/geo"); import geo
    x, y = geo.project(-3.7036, 40.4167)       # EPSG:3035 metres, Canarias inset applied (lat < 30)
    h = geo.lonlat_to_hex(-3.7036, 40.4167)    # int hex id, or None at sea / outside Spain
    h = geo.lonlat_to_hex(lon, lat, snap_km=8) # snap points just off a land hex (ports, beaches) to the nearest land hex
    g = geo.load_grid()                         # dict, see format below
    geo.hex_neighbors(h)                        # ids of the (up to 6) adjacent land hexes

Build pipeline (run in order, all cached): s1_grid.py, s2_elev.py, s3_clc.py, s4_layers.py, s5_write.py.

------------------------------------------------------------------------------------------------
work/out/grid.json  (COLUMNAR: every array in "cols" has length n, index == hex id)
  hexR 5773.5, orient "pointy", crs "EPSG:3035", x0/y0 lattice origin (Kilómetro Cero, Puerta del Sol,
  is hex q=0,r=0), centre of (q,r): x = x0 + R*sqrt(3)*(q + r/2), y = y0 + 1.5*R*r (y north-up).
  insets: [{"id":"canarias","label":"Canarias","box":[x0,y0,x1,y1],
            "shift":{"dq":..,"dr":..,"dx":..,"dy":..}}]  (Canarias hexes are already shifted)
  bbox: [minx,miny,maxx,maxy] of all hexes (post-inset), n, enums {terrain, cover}
  cols:
    id, q, r, x, y        axial coords and centre (post-inset; ids sorted north->south, west->east)
    lon, lat              true centroid (pre-inset) in WGS84
    inset                 1 for Canarias hexes
    muni, muniName        dominant municipality by area (INE 5-digit), prov (2), ccaa (2, INE)
    alias (top level)     [[q, r, id], ...] partial-land cells -> land hex used by lonlat_to_hex
    landFrac              share of the 19 sample points on Spanish land (forced islet hexes can be < 0.4)
    coast                 1 if the hex touches the sea (sea inside it, or a mostly-sea neighbour)
    river                 1 if a Natural Earth 10m river centreline crosses it
    elev, elevMax, elevMin, relief   metres, from 61 samples (Spanish land only) of AWS Terrarium z9
    terrain               index into enums.terrain (llanura / colinas / montaña / alta montaña)
    cover                 index into enums.cover (majority CORINE 2018 class grouped to the enums)
    coverShare            share (0-1) of the hex's CLC pixels in that cover class
    clc                   dominant CORINE level-3 code (e.g. 211, 244, 323); null if no data
work/out/munis.json   {"munis": {code: {name, prov, ccaa, area_km2, lon, lat, x, y, hex}}, "provs": {code: name},
                       "ccaas": {code: name}}  (lon/lat = representative point; x/y projected post-inset)
work/out/muni_hex_weights.json  {code: [[hex_id, weight], ...]}  weights = share of the municipality's
                       area in each land hex (sum 1); tiny/collapsed municipalities -> [[hex, 1.0]]
work/out/geo_layers.json  {neighbors, rivers, seaLabels, provLabels, insets, frame}  (contract geo.json shape)
------------------------------------------------------------------------------------------------
"""
import json
import math
import os

import numpy as np

_HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(os.path.dirname(_HERE)), "out")
GRID_PATH = os.path.join(OUT, "grid.json")
R = 5773.5
SQ3 = math.sqrt(3.0)
CANARIAS_LAT = 30.0

_grid = None
_index = None
_alias = {}
_tf = None


def load_grid():
    """Return the grid dict (cached)."""
    global _grid, _index
    if _grid is None:
        with open(GRID_PATH, encoding="utf-8") as f:
            _grid = json.load(f)
        c = _grid["cols"]
        _index = {(q, r): i for i, (q, r) in enumerate(zip(c["q"], c["r"]))}
        _alias.clear()
        _alias.update({(q, r): i for q, r, i in _grid.get("alias", [])})
    return _grid


def _transformer():
    global _tf
    if _tf is None:
        from pyproj import Transformer
        _tf = Transformer.from_crs(4326, 3035, always_xy=True)
    return _tf


def _shift():
    s = load_grid()["insets"][0]["shift"]
    return s["dx"], s["dy"]


def project(lon, lat):
    """lon/lat (WGS84, scalars or arrays) -> (x, y) EPSG:3035 metres, Canarias inset applied (lat < 30)."""
    scalar = np.isscalar(lon) and np.isscalar(lat)
    lon_a = np.asarray(lon, float)
    lat_a = np.asarray(lat, float)
    x, y = _transformer().transform(lon_a, lat_a)
    x, y = np.asarray(x, float), np.asarray(y, float)
    m = lat_a < CANARIAS_LAT
    if m.any():
        dx, dy = _shift()
        x = np.where(m, x + dx, x)
        y = np.where(m, y + dy, y)
    if scalar:
        return float(x), float(y)
    return x, y


def xy_to_qr(x, y):
    g = load_grid()
    x0, y0 = g["x0"], g["y0"]
    x = np.asarray(x, float) - x0
    y = np.asarray(y, float) - y0
    rf = y / (1.5 * R)
    qf = x / (R * SQ3) - rf / 2.0
    sf = -qf - rf
    q, r, s = np.round(qf), np.round(rf), np.round(sf)
    dq, dr, ds = np.abs(q - qf), np.abs(r - rf), np.abs(s - sf)
    fq = (dq > dr) & (dq > ds)
    fr = (~fq) & (dr > ds)
    q = np.where(fq, -r - s, q)
    r = np.where(fr, -q - s, r)
    return q.astype(int), r.astype(int)


def qr_to_xy(q, r):
    g = load_grid()
    return g["x0"] + R * SQ3 * (q + r / 2.0), g["y0"] + 1.5 * R * r


def xy_to_hex(x, y, snap_km=0):
    """Projected (post-inset) metres -> hex id or None."""
    load_grid()
    q, r = xy_to_qr(x, y)
    h = _index.get((int(q), int(r)))
    if h is None:
        h = _alias.get((int(q), int(r)))
    if h is None and snap_km:
        c = _grid["cols"]
        best, bd = None, snap_km * 1000.0
        rings = int(math.ceil(snap_km * 1000.0 / (R * SQ3))) + 1
        for dq_ in range(-rings, rings + 1):
            for dr_ in range(-rings, rings + 1):
                j = _index.get((int(q) + dq_, int(r) + dr_))
                if j is not None:
                    dd = math.hypot(c["x"][j] - x, c["y"][j] - y)
                    if dd < bd:
                        best, bd = j, dd
        h = best
    return h


def lonlat_to_hex(lon, lat, snap_km=0):
    """lon/lat -> hex id (int) or None (sea / outside Spain). Arrays -> list.
    Lattice cells that hold some Spanish land but failed the 40% land rule (coastal towns, border
    villages) are aliased to an adjacent land hex (grid["alias"]). snap_km>0 additionally snaps any
    remaining point to the nearest land-hex centre within that distance."""
    if np.isscalar(lon):
        x, y = project(lon, lat)
        return xy_to_hex(x, y, snap_km)
    x, y = project(lon, lat)
    return [xy_to_hex(a, b, snap_km) for a, b in zip(np.ravel(x), np.ravel(y))]


def hex_neighbors(h):
    c = load_grid()["cols"]
    q, r = c["q"][h], c["r"][h]
    out = []
    for a, b in ((1, 0), (1, -1), (0, -1), (-1, 0), (-1, 1), (0, 1)):
        j = _index.get((q + a, r + b))
        if j is not None:
            out.append(j)
    return out


def hex_info(h):
    c = load_grid()["cols"]
    return {k: v[h] for k, v in c.items()}


if __name__ == "__main__":
    tests = [("Madrid, Puerta del Sol", -3.703582, 40.416705), ("Las Palmas de Gran Canaria", -15.4134, 28.1248),
             ("Santa Cruz de Tenerife", -16.2546, 28.4682), ("Ceuta", -5.3162, 35.8894), ("Melilla", -2.9381, 35.2923),
             ("Palma", 2.6502, 39.5696), ("Santiago de Compostela", -8.5448, 42.8782), ("Mar Mediterráneo", 4.5, 38.5),
             ("Lisboa (Portugal)", -9.14, 38.72), ("Llívia", 1.98, 42.465), ("Valverde (El Hierro)", -17.915, 27.809)]
    for name, lo, la in tests:
        h = lonlat_to_hex(lo, la)
        x, y = project(lo, la)
        info = hex_info(h) if h is not None else None
        print(f"{name:28s} xy=({x:.0f},{y:.0f}) hex={h}",
              "" if info is None else f"-> {info['muni']} {info['muniName']} prov={info['prov']} ccaa={info['ccaa']} "
                                      f"elev={info['elev']} terrain={info['terrain']} cover={info['cover']}")
