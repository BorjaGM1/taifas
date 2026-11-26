"""Stage 6: quick PNG previews (terrain -> out/grid_preview.png; cover -> raw/geo/cache/cover_preview.png)."""
import json
import math
import os
import sys

from PIL import Image, ImageDraw

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import CACHE, OUT

g = json.load(open(os.path.join(OUT, "grid.json")))
lay = json.load(open(os.path.join(OUT, "geo_layers.json")))
c = g["cols"]
R = g["hexR"]
fx0, fy0, fx1, fy1 = lay["frame"]
S = 900.0  # metres per pixel
W, H = int((fx1 - fx0) / S), int((fy1 - fy0) / S)
P = lambda x, y: ((x - fx0) / S, (fy1 - y) / S)
TER = [(196, 214, 140), (214, 190, 120), (160, 120, 80), (245, 245, 250)]
COV = [(240, 220, 120), (150, 150, 40), (200, 170, 90), (170, 220, 120), (40, 120, 50), (140, 170, 90),
       (230, 200, 160), (200, 40, 40), (80, 160, 220), (230, 230, 240)]


def render(colors, field, path, riv=True):
    im = Image.new("RGB", (W, H), (40, 70, 120))
    dr = ImageDraw.Draw(im)
    for n in lay["neighbors"]:
        for ring in n["rings"]:
            dr.polygon([P(x, y) for x, y in ring], fill=(90, 90, 90))
    bx = g["insets"][0]["box"]
    dr.rectangle([P(bx[0], bx[3]), P(bx[2], bx[1])], outline=(255, 255, 0), width=2)
    ang = [math.radians(30 + 60 * k) for k in range(6)]
    for i in range(g["n"]):
        x, y = c["x"][i], c["y"][i]
        col = colors[field[i]]
        if c["coast"][i] and field is c["terrain"]:
            col = tuple(int(v * 0.8) for v in col)
        dr.polygon([P(x + R * 0.98 * math.cos(a), y + R * 0.98 * math.sin(a)) for a in ang], fill=col)
    if riv:
        for rv in lay["rivers"]:
            for ln in rv["lines"]:
                dr.line([P(x, y) for x, y in ln], fill=(60, 140, 255), width=2)
    for p in lay["provLabels"]:
        dr.text(P(p["x"], p["y"]), p["prov"], fill=(0, 0, 0))
    for s in lay["seaLabels"]:
        dr.text(P(s["x"], s["y"]), s["text"], fill=(220, 230, 255))
    im.save(path)
    print(path, im.size)


render(TER, c["terrain"], os.path.join(OUT, "grid_preview.png"))
render(COV, c["cover"], os.path.join(CACHE, "cover_preview.png"), riv=False)
