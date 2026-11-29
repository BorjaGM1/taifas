"""Caminos (ronda 3): carreteras y ferrocarril de Natural Earth 1:10m y AVE del GTFS de Renfe, encajados en la malla.

    ROOT/work/.venv/bin/python -I ROOT/work/scripts/geo/ways.py [--preview PNG]

Downloads (cached, never executed): work/raw/geo/ne_roads/ne_10m_roads.zip, work/raw/geo/ne_railroads/ne_10m_railroads.zip
(Natural Earth, public domain) and work/raw/geo/renfe_gtfs/google_transit.zip (Renfe, CC BY 4.0).
Writes work/out/ways.json:
    {"name": "ways", "sources": [...], "roads": [[hex id, ...], ...], "rail": [...], "ave": [...],
     "counts": {"roads": {"chains", "hexes", "edges"}, ...}, "checks": {...}, "notes": [...]}
Each chain is a list of land hex ids (work/out/grid.json) in which every two consecutive ids are neighbours. The chains
of one layer share no edge: the hex paths of all its features are merged into one graph and cut at the junctions
(degree != 2), so a junction hex ends one chain and starts the next. A layer whose download fails is left out.
"""
import argparse
import csv
import heapq
import io
import json
import math
import os
import sys
import time
import zipfile
from collections import Counter, defaultdict

import numpy as np
import requests

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.dirname(os.path.dirname(HERE))
RAW = os.path.join(WORK, "raw", "geo")
OUT = os.path.join(WORK, "out")
sys.path.insert(0, HERE)
import geo  # noqa: E402
import shp  # noqa: E402

UA = {"User-Agent": "taifas-hexmap/0.1 (educational project)"}
NE = "https://naciscdn.org/naturalearth/10m/cultural/"
DL = {"roads": (NE + "ne_10m_roads.zip", "ne_roads/ne_10m_roads.zip"),
      "rail": (NE + "ne_10m_railroads.zip", "ne_railroads/ne_10m_railroads.zip"),
      "ave": ("https://ssl.renfe.com/gtransit/Fichero_AV_LD/google_transit.zip", "renfe_gtfs/google_transit.zip")}
BBOX = (-18.5, 27.4, 4.6, 44.0)  # lon/lat box of the grid (Canarias, peninsula, Baleares, Ceuta, Melilla)
ROAD_TYPES = ("Major Highway", "Secondary Highway")  # autopistas/autovías and the main national roads; not "Road"/"Unknown"/ferries
AVE_ROUTES = ("AVE", "AVLO", "AVE Euromed", "AVANT", "AVANT EXP")  # Renfe products that run on the high-speed lines
STEP = 1000.0  # metres between the samples of a line (hexes are 10 km across)
notes = []


def get(key):
    url, rel = DL[key]
    path = os.path.join(RAW, rel)
    if os.path.exists(path) and os.path.getsize(path) > 0:
        return path
    os.makedirs(os.path.dirname(path), exist_ok=True)
    for i in range(4):
        try:
            r = requests.get(url, headers=UA, timeout=180)
            if r.status_code == 200 and r.content[:2] == b"PK":
                with open(path + ".part", "wb") as f:
                    f.write(r.content)
                os.replace(path + ".part", path)
                return path
            print("bad", r.status_code, url, file=sys.stderr)
        except requests.RequestException as e:
            print("err", e, url, file=sys.stderr)
        time.sleep(5 * (i + 1))
    notes.append(f"{key}: la descarga de {url} falló; la clave se omite")
    return None


# ------------------------------------------------------------------ grid helpers
G = geo.load_grid()
C = G["cols"]
IDX, ALIAS = geo._index, geo._alias
QR = list(zip(C["q"], C["r"]))
DIRS = ((1, 0), (1, -1), (0, -1), (-1, 0), (-1, 1), (0, 1))


def cell(q, r):
    h = IDX.get((q, r))
    return ALIAS.get((q, r)) if h is None else h


def hexdist(a, b):
    (q1, r1), (q2, r2) = QR[a], QR[b]
    return max(abs(q1 - q2), abs(r1 - r2), abs(q1 + r1 - q2 - r2))


def hexline(a, b):
    """land hexes on the cube-lerp line from hex a to hex b (both ends included), or None if it leaves the land"""
    n = hexdist(a, b)
    (q1, r1), (q2, r2) = QR[a], QR[b]
    out = []
    for k in range(n + 1):
        t = k / n if n else 0
        qf, rf = q1 + (q2 - q1) * t + 1e-6, r1 + (r2 - r1) * t + 1e-6
        sf = -qf - rf
        q, r, s = round(qf), round(rf), round(sf)
        dq, dr, ds = abs(q - qf), abs(r - rf), abs(s - sf)
        if dq > dr and dq > ds:
            q = -r - s
        elif dr > ds:
            r = -q - s
        h = IDX.get((q, r))
        if h is None:
            return None
        if not out or out[-1] != h:
            out.append(h)
    return out


def landpath(a, b):
    """fewest-steps path over land hexes from hex a to hex b, ties broken by staying near the straight line; None if none"""
    ax, ay = C["x"][a], C["y"][a]
    vx, vy = C["x"][b] - ax, C["y"][b] - ay
    l2 = vx * vx + vy * vy or 1.0

    def off(h):
        x, y = C["x"][h] - ax, C["y"][h] - ay
        t = min(1.0, max(0.0, (x * vx + y * vy) / l2))
        return math.hypot(x - t * vx, y - t * vy)

    best, prev, hq = {a: (0, 0.0)}, {a: None}, [(0, 0.0, a)]
    while hq:
        n, d, u = heapq.heappop(hq)
        if u == b:
            path = []
            while u is not None:
                path.append(u)
                u = prev[u]
            return path[::-1]
        if (n, d) > best[u]:
            continue
        for dq, dr in DIRS:
            v = IDX.get((QR[u][0] + dq, QR[u][1] + dr))
            if v is not None and (n + 1, d + off(v)) < best.get(v, (1 << 30, 0.0)):
                best[v], prev[v] = (n + 1, d + off(v)), u
                heapq.heappush(hq, (n + 1, d + off(v), v))
    return None


def runs_of_xy(x, y):
    """projected polyline -> list of hex runs (consecutive ids neighbours); a run ends where the line leaves the land"""
    px, py = [x[0]], [y[0]]
    for k in range(1, len(x)):
        d = math.hypot(x[k] - x[k - 1], y[k] - y[k - 1])
        n = max(1, int(math.ceil(d / STEP)))
        for j in range(1, n + 1):
            px.append(x[k - 1] + (x[k] - x[k - 1]) * j / n)
            py.append(y[k - 1] + (y[k] - y[k - 1]) * j / n)
    q, r = geo.xy_to_qr(np.array(px), np.array(py))
    runs, cur = [], []
    for a, b in zip(q, r):
        h = cell(int(a), int(b))
        if h is None:
            if len(cur) > 1:
                runs.append(cur)
            cur = []
            continue
        if cur and cur[-1] == h:
            continue
        if cur and hexdist(cur[-1], h) > 1:  # an aliased coastal cell can jump two steps: fill, or cut if it crosses the sea
            fill = hexline(cur[-1], h)
            if fill is None:
                if len(cur) > 1:
                    runs.append(cur)
                cur = [h]
                continue
            cur.extend(fill[1:-1])
        cur.append(h)
    if len(cur) > 1:
        runs.append(cur)
    out = []
    for s in runs:  # a line along a hex border zigzags A B A B: drop the spikes
        t = []
        for h in s:
            if len(t) >= 2 and t[-2] == h:
                t.pop()
                continue
            if not t or t[-1] != h:
                t.append(h)
        if len(t) > 1:
            out.append(t)
    return out


def runs_of_lonlat(pts):
    a = np.asarray(pts, float)
    x, y = geo.project(a[:, 0], a[:, 1])
    return runs_of_xy(np.atleast_1d(x), np.atleast_1d(y))


def chains(seqs):
    """merge hex paths into one graph, drop corner-clip triangles, cut at junctions -> (chains, edge count, hex count)"""
    sup = Counter()
    for s in seqs:
        for a, b in zip(s, s[1:]):
            if a != b:
                sup[(min(a, b), max(a, b))] += 1
    adj = defaultdict(set)
    for a, b in sup:
        adj[a].add(b)
        adj[b].add(a)

    def drop(a, b):
        adj[a].discard(b)
        adj[b].discard(a)
        sup.pop((min(a, b), max(a, b)), None)

    # small detours: a line that clips the corner of a hex makes a triangle A-V-B next to the straight A-B, and two lines
    # one hex apart make an eye A-V-B / A-W-B. A pass-through hex V (two neighbours) with such a shortcut is dropped:
    # nothing gets disconnected, A and B stay joined in one or two steps
    changed = True
    while changed:
        changed = False
        for v in sorted(adj):
            if len(adj[v]) != 2:
                continue
            a, b = sorted(adj[v])
            other = (adj[a] & adj[b]) - {v}
            if b in adj[a] or any(len(adj[w]) != 2 or sup[(min(a, w), max(a, w))] + sup[(min(b, w), max(b, w))] >=
                                  sup[(min(a, v), max(a, v))] + sup[(min(b, v), max(b, v))] for w in other):
                drop(v, a)
                drop(v, b)
                changed = True
        for a, b in sorted(sup):  # a triangle of three through-ways: drop its least used edge
            if (a, b) not in sup:
                continue
            for c in sorted(adj[a] & adj[b]):
                e = min(((min(u, w), max(u, w)) for u, w in ((a, b), (b, c), (a, c))), key=lambda e: (sup[e], e))
                drop(*e)
                changed = True
                break
    nodes = sorted(v for v in adj if adj[v])
    seen = set()
    out = []

    def walk(u, v):
        path = [u, v]
        seen.add((min(u, v), max(u, v)))
        while len(adj[v]) == 2:
            w = next(x for x in sorted(adj[v]) if x != path[-2])
            e = (min(v, w), max(v, w))
            if e in seen:
                break
            seen.add(e)
            path.append(w)
            v = w
        return path

    for u in nodes:
        if len(adj[u]) != 2:
            for v in sorted(adj[u]):
                if (min(u, v), max(u, v)) not in seen:
                    out.append(walk(u, v))
    for u in nodes:  # loops with no junction
        for v in sorted(adj[u]):
            if (min(u, v), max(u, v)) not in seen:
                out.append(walk(u, v))
    out = [p if p[0] <= p[-1] else p[::-1] for p in out]
    out.sort(key=lambda p: (-len(p), p))
    return out, len(sup), len(nodes)


def connected(chs, a, b, slack=1):
    """is there a path along the chains from (a hex within `slack` steps of) a to (one near) b? -> number of hexes or None"""
    adj = defaultdict(set)
    for p in chs:
        for u, v in zip(p, p[1:]):
            adj[u].add(v)
            adj[v].add(u)
    src = [h for h in adj if hexdist(h, a) <= slack]
    dst = {h for h in adj if hexdist(h, b) <= slack}
    prev = {h: None for h in src}
    todo = list(src)
    while todo:
        nxt = []
        for u in todo:
            if u in dst:
                n = 0
                while u is not None:
                    n, u = n + 1, prev[u]
                return n
            for v in adj[u]:
                if v not in prev:
                    prev[v] = u
                    nxt.append(v)
        todo = nxt
    return None


def zip_year(path, member):
    with zipfile.ZipFile(path) as z:
        return z.getinfo(member).date_time[0]


# ------------------------------------------------------------------ layers
ap = argparse.ArgumentParser()
ap.add_argument("--preview", help="write a PNG of the three layers here (a check, not a site file)")
ARGS = ap.parse_args()
out = {"name": "ways", "sources": [], "counts": {}, "checks": {}, "notes": notes}

p = get("roads")
if p:
    seqs, kept = [], Counter()
    for props, parts in shp.read_zip(p, "ne_10m_roads", bbox=BBOX):
        if props.get("featurecla") != "Road" or props.get("type") not in ROAD_TYPES:
            continue
        kept[props["type"]] += 1
        for part in parts:
            seqs += runs_of_lonlat(part)
    out["roads"], ne_, nh = chains(seqs)
    out["counts"]["roads"] = {"chains": len(out["roads"]), "edges": ne_, "hexes": nh}
    with zipfile.ZipFile(p) as z:
        ver = z.read("ne_10m_roads.VERSION.txt").decode().strip()
    out["sources"].append({"id": "ne_roads", "name": f"Natural Earth 1:10m Cultural Vectors: Roads (v{ver})", "publisher": "Natural Earth",
                           "url": "https://www.naturalearthdata.com/downloads/10m-cultural-vectors/roads/", "license": "Public domain",
                           "year": zip_year(p, "ne_10m_roads.shp"), "curated": False,
                           "note": "Tipos Major Highway y Secondary Highway; tramos encajados a cadenas de hexágonos contiguos"})
    notes.append(f"roads: tramos Natural Earth usados por tipo {dict(kept)}")

p = get("rail")
if p:
    seqs, kept = [], 0
    for props, parts in shp.read_zip(p, "ne_10m_railroads", bbox=BBOX):
        kept += 1
        for part in parts:
            seqs += runs_of_lonlat(part)
    out["rail"], ne_, nh = chains(seqs)
    out["counts"]["rail"] = {"chains": len(out["rail"]), "edges": ne_, "hexes": nh}
    with zipfile.ZipFile(p) as z:
        ver = z.read("ne_10m_railroads.VERSION.txt").decode().strip()
    out["sources"].append({"id": "ne_railroads", "name": f"Natural Earth 1:10m Cultural Vectors: Railroads (v{ver})", "publisher": "Natural Earth",
                           "url": "https://www.naturalearthdata.com/downloads/10m-cultural-vectors/railroads/", "license": "Public domain",
                           "year": zip_year(p, "ne_10m_railroads.shp"), "curated": False,
                           "note": "Todas las líneas del fichero; tramos encajados a cadenas de hexágonos contiguos"})
    notes.append(f"rail: {kept} tramos Natural Earth en la caja de la malla")

p = get("ave")
if p:
    with zipfile.ZipFile(p) as z:
        rd = lambda n: list(csv.DictReader(io.TextIOWrapper(z.open(n), encoding="utf-8-sig")))  # noqa: E731
        routes = {r["route_id"]: r["route_short_name"].strip() for r in rd("routes.txt")}
        trips = {t["trip_id"]: routes.get(t["route_id"]) for t in rd("trips.txt")}
        stops = {s["stop_id"].strip(): (float(s["stop_lon"]), float(s["stop_lat"]), s["stop_name"].strip()) for s in rd("stops.txt")}
        seq = defaultdict(list)
        for st in rd("stop_times.txt"):
            if trips.get(st["trip_id"]) in AVE_ROUTES:
                seq[st["trip_id"]].append((int(st["stop_sequence"]), st["stop_id"].strip()))
        gtfs_year = z.getinfo("stops.txt").date_time[0]
    # station graph from consecutive stops of every high-speed trip, on the hexes of the stations (the stations of one city
    # in one hex merge); an express edge that skips stations (Madrid-Barcelona without stopping) is dropped when the
    # stopping chain is at most 60 % longer, so each pair of neighbouring stations keeps one straight stretch between hex
    # centres (the GTFS has no shapes.txt: the track geometry is not published). The edges are tried from the fewest trips
    # up: an express runs a few times a day, the real track between two stations carries every train that stops at both
    # (Santiago-Ourense, 214 trips, stays; Vilagarcía-Ourense, 10 trips by way of Santiago, goes)
    st_hex = {}
    for k, (lo, la, _) in stops.items():
        h = geo.lonlat_to_hex(lo, la, snap_km=8)
        if h is not None:
            st_hex[k] = h
    sx = {h: (C["x"][h], C["y"][h]) for h in set(st_hex.values())}
    dist = lambda a, b: math.hypot(sx[a][0] - sx[b][0], sx[a][1] - sx[b][1])  # noqa: E731
    E = Counter()  # pair of station hexes -> trips that run between them without stopping
    for t, s in seq.items():
        s = [st_hex.get(x) for _, x in sorted(s)]  # a stop abroad (Marseille, Lyon) has no hex and breaks the stretch
        for a, b in zip(s, s[1:]):
            if a is not None and b is not None and a != b:
                E[(min(a, b), max(a, b))] += 1
    adj = defaultdict(dict)
    for a, b in E:
        adj[a][b] = adj[b][a] = dist(a, b)

    def sp(a, b, skip):
        best = {a: 0.0}
        hq = [(0.0, a)]
        while hq:
            d, u = heapq.heappop(hq)
            if u == b:
                return d
            if d > best.get(u, 1e18):
                continue
            for v, w in adj[u].items():
                if (min(u, v), max(u, v)) == skip:
                    continue
                if d + w < best.get(v, 1e18):
                    best[v] = d + w
                    heapq.heappush(hq, (d + w, v))
        return None

    dropped = 0
    for a, b in sorted(E, key=lambda e: (E[e], -dist(*e), e)):
        alt = sp(a, b, (a, b))
        if alt is not None and alt <= 1.6 * dist(a, b):
            del adj[a][b], adj[b][a]
            dropped += 1
    seqs, by_land = [], []
    hname = {h: stops[k][2] for k, h in sorted(st_hex.items(), reverse=True)}  # a station name per hex, for the notes
    for a in sorted(adj):
        for b in sorted(adj[a]):
            if a < b:
                rr = runs_of_xy(np.array([sx[a][0], sx[b][0]]), np.array([sx[a][1], sx[b][1]]))
                if not (len(rr) == 1 and rr[0][0] == a and rr[0][-1] == b):  # the straight line crosses the sea (golfo de
                    lp = landpath(a, b)  # Sant Jordi, Camp de Tarragona-Castelló): go round by the land hexes instead
                    if lp:
                        rr = [lp]
                        by_land.append(f"{hname[a]}-{hname[b]} ({len(lp) - 1} pasos)")
                seqs += rr
    out["ave"], ne_, nh = chains(seqs)
    out["counts"]["ave"] = {"chains": len(out["ave"]), "edges": ne_, "hexes": nh}
    nst = len({x for s in seq.values() for _, x in s})
    out["sources"].append({"id": "renfe_gtfs", "name": "Horarios de alta velocidad, larga distancia y media distancia (GTFS)", "publisher": "Renfe",
                           "url": "https://data.renfe.com/dataset/horarios-de-alta-velocidad-larga-distancia-y-media-distancia",
                           "license": "CC BY 4.0", "year": gtfs_year, "curated": False,
                           "note": f"Trenes {', '.join(AVE_ROUTES)}: {len(seq)} viajes, {nst} estaciones; línea recta entre estaciones consecutivas, por tierra donde la recta cruza el mar"})
    notes.append(f"ave: {len(seq)} viajes de {', '.join(AVE_ROUTES)}, {nst} estaciones, {len(E)} pares de estaciones seguidas, "
                 f"{dropped} saltos exprés quitados; el GTFS no trae shapes.txt: tramos rectos entre estaciones")
    notes.append(f"ave: {len(by_land)} tramo(s) cuya recta cruza el mar, por tierra (el camino con menos casillas): {', '.join(by_land)}")

# ------------------------------------------------------------------ checks: Madrid - Zaragoza - Barcelona along each layer
MUN = json.load(open(os.path.join(OUT, "munis.json"), encoding="utf-8"))["munis"]
TOWNS = {"Madrid": "28079", "Zaragoza": "50297", "Barcelona": "08019", "Sevilla": "41091", "Valencia": "46250"}
th = {k: MUN[c]["hex"] for k, c in TOWNS.items()}
for k in ("roads", "rail", "ave"):
    if k in out:
        out["checks"][k] = {f"{a}-{b}": connected(out[k], th[a], th[b]) for a, b in
                            (("Madrid", "Zaragoza"), ("Zaragoza", "Barcelona"), ("Madrid", "Sevilla"), ("Madrid", "Valencia"))}
for k, v in out["checks"].items():
    print(k, out["counts"][k], v)
with open(os.path.join(OUT, "ways.json"), "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
print("\n".join(notes))

if ARGS.preview:
    from PIL import Image, ImageDraw
    X, Y = np.array(C["x"], float), np.array(C["y"], float)
    s = 0.0009
    W, H = int((X.max() - X.min()) * s) + 40, int((Y.max() - Y.min()) * s) + 40
    px = lambda h: (20 + (X[h] - X.min()) * s, 20 + (Y.max() - Y[h]) * s)  # noqa: E731
    im = Image.new("RGB", (W, H), (20, 28, 48))
    d = ImageDraw.Draw(im)
    for h in range(len(X)):
        x, y = px(h)
        d.ellipse([x - 2.5, y - 2.5, x + 2.5, y + 2.5], fill=(70, 64, 52))
    for k, col, w in (("roads", (210, 170, 110), 2), ("rail", (150, 150, 170), 2), ("ave", (230, 60, 50), 2)):
        for ch in out.get(k, []):
            d.line([px(h) for h in ch], fill=col, width=w)
    im.save(ARGS.preview)
