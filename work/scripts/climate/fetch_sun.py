"""Fetch Open-Meteo (ERA5) sunshine duration on a coarse lattice for the sun lens.

Only one variable and 1 year (2023), on a 0.5 deg peninsula lattice plus every island/enclave point, so the whole run
fits in one day of the free quota (the 10-year, 4-variable climate fetch did not). ERA5 sunshine runs ~25-30 %
above station measurements; calibrate_sun.py rescales it with AEMET station normals.

Usage: python -I fetch_sun.py            -> writes raw/climate/sun_om.json  [[lon, lat, region, hours_per_year], ...]
Exit code 3 = daily quota still exhausted (nothing lost: finished batches are cached).
"""
import json, os, sys, time
import numpy as np, requests

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, "raw", "climate")
CACHE = os.path.join(RAW, "sun_batches"); os.makedirs(CACHE, exist_ok=True)
UA = {"User-Agent": "taifas-hexmap/0.1 (educational project)"}
URL = "https://archive-api.open-meteo.com/v1/archive"
START, END, BATCH, SLEEP = "2023-01-01", "2023-12-31", 20, 65  # weight ~26 calls/point: 312 pts ~8.1k < 10k daily; 20 pts ~520 < 600/min
NYEARS = 1


def lattice():
    pen = json.load(open(os.path.join(RAW, "lattice.json")))     # 0.25 deg, peninsula + some islands
    isl = json.load(open(os.path.join(RAW, "lattice2.json")))    # islands / Baleares / enclaves
    pts, seen = [], set()
    for lon, lat, reg in pen:
        if reg == "peninsula" and (round(lon * 4) % 2 or round(lat * 4) % 2):
            continue  # keep every other point -> 0.5 deg on the peninsula
        key = (round(lon, 3), round(lat, 3))
        if key not in seen:
            seen.add(key); pts.append([lon, lat, reg])
    for lon, lat, reg in isl:
        key = (round(lon, 3), round(lat, 3))
        if key not in seen:
            seen.add(key); pts.append([lon, lat, reg])
    return pts


def main():
    pts = lattice()
    nb = (len(pts) + BATCH - 1) // BATCH
    print(f"{len(pts)} points, {nb} batches", flush=True)
    for b in range(nb):
        out = os.path.join(CACHE, f"b{BATCH}_{b:03d}.json")
        if os.path.exists(out):
            continue
        chunk = pts[b * BATCH:(b + 1) * BATCH]
        params = {"latitude": ",".join(f"{p[1]:.4f}" for p in chunk), "longitude": ",".join(f"{p[0]:.4f}" for p in chunk),
                  "start_date": START, "end_date": END, "daily": "sunshine_duration", "timezone": "GMT"}
        wait = 60
        for _ in range(40):
            try:
                r = requests.get(URL, params=params, headers=UA, timeout=300)
            except Exception as e:
                print("err", b, e, flush=True); time.sleep(wait); wait = min(wait * 2, 900); continue
            if r.status_code == 200:
                js = r.json()
                js = js if isinstance(js, list) else [js]
                res = []
                for p, loc in zip(chunk, js):
                    v = np.array([np.nan if x is None else x for x in loc["daily"]["sunshine_duration"]], float)
                    ok = np.isfinite(v).mean()
                    res.append([p[0], p[1], p[2], float(np.nanmean(v) * 365.25 / 3600) if ok > 0.9 else None])
                json.dump(res, open(out, "w"))
                print(time.strftime("%H:%M:%S"), "ok", b + 1, "/", nb, flush=True)
                break
            low = r.text.lower()
            print(time.strftime("%H:%M:%S"), "http", r.status_code, b, r.text[:160], flush=True)
            if r.status_code == 429 and "daily" in low:
                print("DAILY LIMIT", flush=True); sys.exit(3)
            time.sleep(65 if "minutely" in low else 300 if "hourly" in low else wait)
            wait = min(wait * 2, 900)
        else:
            print("giving up batch", b, flush=True); sys.exit(1)
        time.sleep(SLEEP)
    allres = []
    for b in range(nb):
        allres += json.load(open(os.path.join(CACHE, f"b{BATCH}_{b:03d}.json")))
    json.dump(allres, open(os.path.join(RAW, "sun_om.json"), "w"))
    print("DONE", len(allres), "points ->", os.path.join(RAW, "sun_om.json"), flush=True)


if __name__ == "__main__":
    main()
