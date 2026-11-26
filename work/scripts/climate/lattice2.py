"""Reduced Open-Meteo lattice (rate limits): islands + Ceuta/Melilla (all vars) and a 1-degree peninsula lattice (for sunHours)."""
import json, os, sys, glob
import numpy as np
from shapely.geometry import Point
from shapely.prepared import prep
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lattice import spain_geom, RAW, frange
g = prep(spain_geom())
done = set()
for f in glob.glob(os.path.join(RAW, "om_batches", "2015-01-01_2024-12-31_b10_*.json")):
    for p in json.load(open(f)): done.add((p[0], p[1]))
pts = []
for la in frange(38.625, 40.125, 0.25):
    for lo in frange(1.125, 4.375, 0.25):
        if g.contains(Point(lo, la)): pts.append((float(lo), float(la), "baleares"))
for la in frange(27.6, 29.4, 0.2):
    for lo in frange(-18.2, -13.4, 0.2):
        if g.contains(Point(lo, la)): pts.append((float(lo), float(la), "canarias"))
pts += [(-5.32, 35.89, "ceuta"), (-2.94, 35.29, "melilla")]
nis = len(pts)
lat_all = json.load(open(os.path.join(RAW, "lattice.json")))
for lo, la, reg in lat_all:
    if reg == "peninsula" and lo % 1.0 == 0 and la % 1.0 == 0 and (lo, la) not in done:
        pts.append((lo, la, "peninsula"))
print(nis, len(pts) - nis)
json.dump(pts, open(os.path.join(RAW, "lattice2.json"), "w"))
