"""Build land lattice points for Spain from Natural Earth 10m admin0 (Spain polygon)."""
import json, sys, os
import numpy as np
from shapely.geometry import shape, Point
from shapely.prepared import prep
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, "raw", "climate")

def spain_geom():
    d = json.load(open(os.path.join(RAW, "ne.geojson")))
    for f in d["features"]:
        if f["properties"].get("ADM0_A3") == "ESP":
            return shape(f["geometry"])
    raise SystemExit("Spain not found")

def frange(a, b, s):
    return np.round(np.arange(a, b + 1e-9, s), 4)

def build():
    g = spain_geom()
    pg = prep(g)
    pts = []
    def add(lons, lats, region):
        for la in lats:
            for lo in lons:
                if pg.contains(Point(lo, la)):
                    pts.append((float(lo), float(la), region))
    # peninsula (0.25 deg), excluding Baleares box
    for la in frange(36.0, 43.75, 0.25):
        for lo in frange(-9.25, 3.25, 0.25):
            if lo > 1.0 and la < 40.2:   # Baleares box handled separately
                continue
            if pg.contains(Point(lo, la)):
                pts.append((float(lo), float(la), "peninsula"))
    # Baleares 0.125
    add(frange(1.125, 4.375, 0.125), frange(38.625, 40.125, 0.125), "baleares")
    # Canarias 0.1
    add(frange(-18.2, -13.4, 0.1), frange(27.6, 29.4, 0.1), "canarias")
    # Ceuta / Melilla explicit
    pts.append((-5.32, 35.89, "ceuta"))
    pts.append((-2.94, 35.29, "melilla"))
    return pts

if __name__ == "__main__":
    pts = build()
    from collections import Counter
    print(len(pts), Counter(p[2] for p in pts))
    json.dump(pts, open(os.path.join(RAW, "lattice.json"), "w"))
