"""Fetch Open-Meteo archive daily data for lattice points, aggregate per point, cache per batch."""
import json, os, sys, time
import numpy as np, requests
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, "raw", "climate")
CACHE = os.path.join(RAW, "om_batches"); os.makedirs(CACHE, exist_ok=True)
UA = {"User-Agent": "taifas-hexmap/0.1 (educational project)"}
START, END = sys.argv[1] if len(sys.argv) > 1 else "2015-01-01", sys.argv[2] if len(sys.argv) > 2 else "2024-12-31"
BATCH = int(sys.argv[3]) if len(sys.argv) > 3 else 50
SLEEP = float(sys.argv[4]) if len(sys.argv) > 4 else 20
URL = "https://archive-api.open-meteo.com/v1/archive"
VARS = "temperature_2m_max,temperature_2m_min,precipitation_sum,sunshine_duration"

def agg(loc):
    d = loc["daily"]; t = d["time"]
    nyears = int(END[:4]) - int(START[:4]) + 1
    mon = np.array([int(s[5:7]) for s in t])
    f = lambda k: np.array([np.nan if v is None else v for v in d[k]], float)
    tx, tn, pr, sun = f("temperature_2m_max"), f("temperature_2m_min"), f("precipitation_sum"), f("sunshine_duration")
    valid = np.isfinite(tx).mean()
    return {"tmaxJul": float(np.nanmean(tx[mon == 7])), "tminJan": float(np.nanmean(tn[mon == 1])),
            "precipYear": float(np.nansum(pr) / nyears), "sunHours": float(np.nansum(sun) / 3600 / nyears),
            "hotDays": float(np.sum(tx >= 35) / nyears), "frostDays": float(np.sum(tn < 0) / nyears),
            "elev": loc.get("elevation"), "valid": float(valid)}

def main():
    LAT = os.environ.get("LATTICE", "lattice.json"); pts = json.load(open(os.path.join(RAW, LAT)))
    tag = f"{START}_{END}_b{BATCH}" + ("" if LAT == "lattice.json" else "_" + LAT.split(".")[0])
    nb = (len(pts) + BATCH - 1) // BATCH
    for b in range(nb):
        out = os.path.join(CACHE, f"{tag}_{b:03d}.json")
        if os.path.exists(out):
            continue
        chunk = pts[b * BATCH:(b + 1) * BATCH]
        params = {"latitude": ",".join(f"{p[1]:.4f}" for p in chunk), "longitude": ",".join(f"{p[0]:.4f}" for p in chunk),
                  "start_date": START, "end_date": END, "daily": VARS, "timezone": "GMT"}
        wait = 60
        for attempt in range(40):
            try:
                r = requests.get(URL, params=params, headers=UA, timeout=300)
            except Exception as e:
                print("err", b, e, flush=True); time.sleep(wait); wait *= 2; continue
            if r.status_code == 200:
                js = r.json()
                if isinstance(js, dict): js = [js]
                res = [[p[0], p[1], p[2], agg(loc)] for p, loc in zip(chunk, js)]
                json.dump(res, open(out, "w"))
                print(time.strftime("%H:%M:%S"), "ok", b, "/", nb, len(res), flush=True)
                break
            print(time.strftime("%H:%M:%S"), "http", r.status_code, b, r.text[:200], flush=True)
            low = r.text.lower()
            if r.status_code == 429 and "daily" in low:
                print("DAILY LIMIT — stopping", flush=True); return
            if r.status_code == 429 and "minutely" in low:
                time.sleep(65); continue
            if r.status_code == 429 and "hourly" in low:
                time.sleep(300); continue
            time.sleep(wait); wait = min(wait * 2, 900)
        else:
            print("giving up batch", b, flush=True)
        time.sleep(SLEEP)
    print("DONE", flush=True)

if __name__ == "__main__":
    main()
