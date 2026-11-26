"""Stage 2: elevation per land hex from AWS Terrarium tiles (z9), 61 sample points per hex
(only points falling on Spanish land are used). Writes cache/s2.pkl"""
import math
import os
import pickle
import sys
import time

import numpy as np
import shapely
from PIL import Image
from shapely.strtree import STRtree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import CACHE, RAW, get, inv, sub_offsets

Z = 9
d = pickle.load(open(os.path.join(CACHE, "s1.pkl"), "rb"))
L = d["L"]
cx, cy = d["cx"][L], d["cy"][L]
off = sub_offsets(4, 1150.0)  # 61 points, max 4.6 km from centre (inradius 5 km)
px = (cx[:, None] + off[None, :, 0]).ravel()
py = (cy[:, None] + off[None, :, 1]).ravel()
geoms = np.array(d["geoms"])
spain = np.where(d["is_spain"])[0]
tree = STRtree(geoms[spain])
pi, _ = tree.query(shapely.points(px, py), predicate="intersects")
onland = np.zeros(len(px), bool)
onland[pi] = True
lon, lat = inv(px, py)
lon, lat = np.asarray(lon), np.asarray(lat)
n = 2 ** Z
fx = (lon + 180.0) / 360.0 * n
latr = np.radians(lat)
fy = (1.0 - np.log(np.tan(latr) + 1.0 / np.cos(latr)) / math.pi) / 2.0 * n
tx, ty = np.floor(fx).astype(int), np.floor(fy).astype(int)
ix = np.clip(((fx - tx) * 256).astype(int), 0, 255)
iy = np.clip(((fy - ty) * 256).astype(int), 0, 255)
tiles = sorted(set(zip(tx.tolist(), ty.tolist())))
print("tiles needed", len(tiles))
elev = np.full(len(px), np.nan)
failed = []
for k, (a, b) in enumerate(tiles):
    path = os.path.join(RAW, "terrarium", str(Z), str(a), f"{b}.png")
    fresh = not os.path.exists(path)
    p = get(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{a}/{b}.png", path, timeout=60)
    if fresh:
        time.sleep(0.05)
    if p is None:
        failed.append((a, b))
        continue
    im = np.asarray(Image.open(p).convert("RGB")).astype(np.float64)
    e = im[:, :, 0] * 256 + im[:, :, 1] + im[:, :, 2] / 256 - 32768
    m = (tx == a) & (ty == b)
    elev[m] = e[iy[m], ix[m]]
    if k % 50 == 0:
        print(k, "/", len(tiles))
print("failed tiles", failed)
E = elev.reshape(len(L), -1)
M = onland.reshape(len(L), -1) & np.isfinite(E)
res = {}
mean = np.full(len(L), np.nan)
mx = np.full(len(L), np.nan)
mn = np.full(len(L), np.nan)
sd = np.full(len(L), np.nan)
for i in range(len(L)):
    v = E[i][M[i]]
    if len(v) == 0:  # forced islet hex: fall back to the positive samples
        v = E[i][np.isfinite(E[i]) & (E[i] > 0)]
        if len(v) == 0:
            v = np.array([0.0])
    v = np.maximum(v, 0.0)
    mean[i], mx[i], mn[i], sd[i] = v.mean(), v.max(), v.min(), v.std()
pickle.dump(dict(mean=mean, max=mx, min=mn, std=sd, npts=M.sum(1), failed=failed), open(os.path.join(CACHE, "s2.pkl"), "wb"))
print("elev mean pct", np.nanpercentile(mean, [0, 10, 50, 90, 99, 100]))
print("relief pct", np.nanpercentile(mx - mn, [0, 10, 50, 90, 99, 100]))
print("max elev", np.nanmax(mx))
