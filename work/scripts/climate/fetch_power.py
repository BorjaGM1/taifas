"""NASA POWER (MERRA-2, ~0.5deg) daily point data for Ceuta and Melilla (Open-Meteo daily quota exhausted)."""
import json, os, sys, time, requests
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lattice import RAW
UA = {"User-Agent": "taifas-hexmap/0.1 (educational project)"}
out = []
for name, lon, lat in [("ceuta", -5.32, 35.89), ("melilla", -2.94, 35.29)]:
    cache = os.path.join(RAW, f"power_{name}.json")
    if not os.path.exists(cache):
        r = requests.get("https://power.larc.nasa.gov/api/temporal/daily/point", headers=UA, timeout=300, params=dict(
            parameters="T2M_MAX,T2M_MIN,PRECTOTCORR", community="AG", longitude=lon, latitude=lat,
            start="20150101", end="20241231", format="JSON"))
        r.raise_for_status(); open(cache, "w").write(r.text); time.sleep(2)
    p = json.load(open(cache))["properties"]["parameter"]
    days = sorted(p["T2M_MAX"]); mon = np.array([int(d[4:6]) for d in days])
    g = lambda k: np.array([np.nan if p[k][d] == -999 else p[k][d] for d in days], float)
    tx, tn, pr = g("T2M_MAX"), g("T2M_MIN"), g("PRECTOTCORR")
    out.append([lon, lat, name, {"tmaxJul": float(np.nanmean(tx[mon == 7])), "tminJan": float(np.nanmean(tn[mon == 1])),
                "precipYear": float(np.nanmean(pr) * 365.25), "hotDays": float(np.sum(tx >= 35) / np.isfinite(tx).sum() * 365.25),
                "frostDays": float(np.sum(tn < 0) / np.isfinite(tn).sum() * 365.25)}])
json.dump(out, open(os.path.join(RAW, "power_points.json"), "w")); print(out)
