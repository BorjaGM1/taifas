"""Stage 3: CORINE Land Cover 2018 per hex.
The EEA ArcGIS services (image.discomap.eea.europa.eu) timed out, so we use the IGN/CNIG INSPIRE WMS
https://servicios.idee.es/wms-inspire/ocupacion-suelo (layer LC.LandCoverSurfaces), which renders
CLC2018 level-3 classes with the standard CLC palette at scales < 1:50 000 (visible from 1:350 000).
We request PNG tiles directly in EPSG:3035 at 90 m/px, decode each pixel to the nearest standard
CLC colour, and histogram classes per hex (every pixel whose centre falls in the hex)."""
import os
import pickle
import sys
import time

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import CACHE, R, RAW, get, xy_to_axial

CLC = {
    111: (230, 0, 77), 112: (255, 0, 0), 121: (204, 77, 242), 122: (204, 0, 0), 123: (230, 204, 204),
    124: (230, 204, 230), 131: (166, 0, 204), 132: (166, 77, 0), 133: (255, 77, 255), 141: (255, 166, 255),
    142: (255, 230, 255), 211: (255, 255, 168), 212: (255, 255, 0), 213: (230, 230, 0), 221: (230, 128, 0),
    222: (242, 166, 77), 223: (230, 166, 0), 231: (230, 230, 77), 241: (255, 230, 166), 242: (255, 230, 77),
    243: (230, 204, 77), 244: (242, 204, 166), 311: (128, 255, 0), 312: (0, 166, 0), 313: (77, 255, 0),
    321: (204, 242, 77), 322: (166, 255, 128), 323: (166, 230, 77), 324: (166, 242, 0), 331: (230, 230, 230),
    332: (204, 204, 204), 333: (204, 255, 204), 334: (0, 0, 0), 335: (166, 230, 204), 411: (166, 166, 255),
    412: (77, 77, 255), 421: (204, 204, 255), 422: (230, 230, 255), 423: (166, 166, 230), 511: (0, 204, 242),
    512: (128, 242, 230), 521: (0, 255, 166), 522: (166, 255, 230), 523: (230, 242, 255),
}
CODES = np.array(sorted(CLC))
PAL = np.array([CLC[c] for c in CODES], float)
RES = 90.0
NPX = 2000
SPAN = RES * NPX
URL = ("https://servicios.idee.es/wms-inspire/ocupacion-suelo?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap"
       "&LAYERS=LC.LandCoverSurfaces&STYLES=&CRS=EPSG:3035&BBOX={miny},{minx},{maxy},{maxx}"
       "&WIDTH={n}&HEIGHT={n}&FORMAT=image/png")

d = pickle.load(open(os.path.join(CACHE, "s1.pkl"), "rb"))
L = d["L"]
cx, cy = d["cx"][L], d["cy"][L]
key = {(int(a), int(b)): i for i, (a, b) in enumerate(zip(d["Q"][L], d["Rr"][L]))}
# tile origins on a fixed SPAN lattice; expand to all combos of x/y tile index around each hex
tiles = set()
for x, y in zip(cx, cy):
    for ddx in (-R, R):
        for ddy in (-R, R):
            tiles.add((int(np.floor((x + ddx) / SPAN)), int(np.floor((y + ddy) / SPAN))))
tiles = sorted(tiles)
print("tiles", len(tiles))
hist = np.zeros((len(L), len(CODES)), np.int64)
failed = []
for k, (ti, tj) in enumerate(tiles):
    minx, miny = ti * SPAN, tj * SPAN
    path = os.path.join(RAW, "clc", f"t_{ti}_{tj}.png")
    fresh = not os.path.exists(path)
    p = get(URL.format(minx=minx, miny=miny, maxx=minx + SPAN, maxy=miny + SPAN, n=NPX), path, timeout=180)
    if fresh:
        time.sleep(0.5)
    if p is None:
        failed.append((ti, tj))
        continue
    try:
        im = np.asarray(Image.open(p).convert("RGBA"))
    except Exception as e:  # service error (XML) instead of an image
        failed.append((ti, tj))
        os.remove(p)
        continue
    rgb = im[:, :, :3].reshape(-1, 3).astype(np.int64)
    alpha = im[:, :, 3].reshape(-1)
    packed = rgb[:, 0] * 65536 + rgb[:, 1] * 256 + rgb[:, 2]
    u, inv_ = np.unique(packed, return_inverse=True)
    ur = np.column_stack([u // 65536, (u // 256) % 256, u % 256]).astype(float)
    dist = ((ur[:, None, :] - PAL[None, :, :]) ** 2).sum(-1)
    cls_u = dist.argmin(1)
    far = dist.min(1) > 40 ** 2  # not a CLC colour (white background, labels)
    cls = cls_u[inv_]
    white = (rgb.min(1) >= 248)  # WMS background (no data: outside Spain), not CLC 142
    bad = far[inv_] | (alpha < 128) | white
    # pixel centres (row 0 = north)
    jj, ii = np.meshgrid(np.arange(NPX), np.arange(NPX))
    pxx = (minx + (jj + 0.5) * RES).ravel()
    pyy = (miny + SPAN - (ii + 0.5) * RES).ravel()
    q, r = xy_to_axial(pxx, pyy)
    # dict lookup on unique (q, r) pairs only
    _, first, inv2 = np.unique(q * 100000 + r, return_index=True, return_inverse=True)
    uh = np.array([key.get((int(a), int(b)), -1) for a, b in zip(q[first], r[first])])
    h = uh[inv2]
    ok = (h >= 0) & ~bad
    np.add.at(hist, (h[ok], cls[ok]), 1)
    print(k + 1, "/", len(tiles), (ti, tj), "valid px", int(ok.sum()), flush=True)
print("failed", failed)
pickle.dump(dict(codes=CODES, hist=hist, failed=failed), open(os.path.join(CACHE, "s3.pkl"), "wb"))
print("hexes with no CLC pixels", int((hist.sum(1) == 0).sum()))
