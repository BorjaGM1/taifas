"""Fetch AEMET 1991-2020 climatological normals (sunshine) for every station in the AEMET inventory.

Only the principal stations publish normals and only some of those measure sunshine; the rest answer 404.
Needs AEMET_API_KEY in ../../.env (project root) or the environment. Never prints the key.

Usage: python -I fetch_aemet_sun.py -> raw/climate/aemet_sun.json
    [{"id", "name", "prov", "lon", "lat", "alt", "hours", "years"}, ...]   hours = mean sunshine hours per year
Per-station answers are cached in raw/climate/aemet_normals/ so a rerun resumes.
"""
import json, os, sys, time
import requests

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, "raw", "climate")
CACHE = os.path.join(RAW, "aemet_normals"); os.makedirs(CACHE, exist_ok=True)
API = "https://opendata.aemet.es/opendata/api"
DAYS = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]


def key():
    k = os.environ.get("AEMET_API_KEY")
    if not k:
        env = os.path.join(os.path.dirname(ROOT), ".env")
        for line in open(env):
            if line.startswith("AEMET_API_KEY="):
                k = line.split("=", 1)[1].strip()
    if not k:
        sys.exit("AEMET_API_KEY missing")
    return k


S = requests.Session()
S.headers.update({"api_key": key(), "User-Agent": "taifas-hexmap/0.1 (educational project)"})


def get(path):
    """Two-step AEMET call: metadata envelope, then the 'datos' URL. Returns parsed JSON or None for 404."""
    wait = 20
    for _ in range(30):
        try:
            r = S.get(API + path, timeout=60)
            if r.status_code == 429:
                time.sleep(wait); wait = min(wait * 2, 300); continue
            env = r.json()
            st = int(env.get("estado", r.status_code))
            if st == 404:
                return None
            if st == 429:
                time.sleep(wait); wait = min(wait * 2, 300); continue
            if st != 200:
                print("estado", st, path, env.get("descripcion"), flush=True); time.sleep(wait); continue
            d = S.get(env["datos"], timeout=60)
            if d.status_code == 429:
                time.sleep(wait); wait = min(wait * 2, 300); continue
            return json.loads(d.content.decode("latin1"))
        except Exception as e:
            print("err", path, e, flush=True); time.sleep(wait); wait = min(wait * 2, 300)
    raise SystemExit("giving up " + path)


def dms(s):
    """AEMET '402700N' / '034000W' -> decimal degrees."""
    h = s[-1]; s = s[:-1]
    v = int(s[:-4]) + int(s[-4:-2]) / 60 + int(s[-2:]) / 3600
    return -v if h in "SW" else v


def fnum(x):
    try:
        return float(str(x).replace(",", "."))
    except (TypeError, ValueError):
        return None


def annual_hours(rows):
    by = {r.get("mes"): r for r in rows}
    a = by.get("13")
    if a and fnum(a.get("inso_md")) is not None and (fnum(a.get("inso_n")) or 0) >= 15:
        return fnum(a["inso_md"]) * 365.25, fnum(a["inso_n"])
    tot, ns = 0.0, []
    for m in range(1, 13):
        r = by.get(f"{m:02d}")
        v = fnum(r.get("inso_md")) if r else None
        n = fnum(r.get("inso_n")) if r else None
        if v is None or (n or 0) < 15:
            return None, None
        tot += v * DAYS[m - 1]; ns.append(n)
    return tot, min(ns)


def main():
    inv_path = os.path.join(RAW, "aemet_inventory.json")
    if not os.path.exists(inv_path):
        json.dump(get("/valores/climatologicos/inventarioestaciones/todasestaciones"), open(inv_path, "w"), ensure_ascii=False)
    inv = json.load(open(inv_path))
    print(len(inv), "stations in inventory", flush=True)
    out = []
    for i, s in enumerate(inv):
        sid = s["indicativo"]
        cp = os.path.join(CACHE, sid.replace("/", "_") + ".json")
        if os.path.exists(cp):
            rows = json.load(open(cp))
        else:
            rows = get(f"/valores/climatologicos/normales/estacion/{sid}") or []
            json.dump(rows, open(cp, "w"), ensure_ascii=False)
            time.sleep(1.2)
        h, n = annual_hours(rows) if rows else (None, None)
        if h:
            out.append({"id": sid, "name": s.get("nombre"), "prov": s.get("provincia"), "lon": round(dms(s["longitud"]), 4),
                        "lat": round(dms(s["latitud"]), 4), "alt": fnum(s.get("altitud")), "hours": round(h), "years": n})
        if i % 50 == 0:
            print(time.strftime("%H:%M:%S"), i, "/", len(inv), "with sun:", len(out), flush=True)
    json.dump(out, open(os.path.join(RAW, "aemet_sun.json"), "w"), ensure_ascii=False, indent=0)
    print("DONE", len(out), "stations with sunshine normals", flush=True)


if __name__ == "__main__":
    main()
