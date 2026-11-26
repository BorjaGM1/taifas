"""USGS FDSN earthquakes M>=3 since 1980 around Spain (peninsula+Baleares+Alboran box, Canarias box)."""
import json, os, time, requests
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, "raw", "climate")
UA = {"User-Agent": "taifas-hexmap/0.1 (educational project)"}
URL = "https://earthquake.usgs.gov/fdsnws/event/1/query"
BOXES = {"pen": (34.8, 44.5, -10.5, 5.0), "can": (27.0, 29.8, -18.8, -13.0)}
for k, (a, b, c, d) in BOXES.items():
    for y0, y1 in [(1980, 2000), (2000, 2013), (2013, 2027)]:
        out = os.path.join(RAW, f"usgs_{k}_{y0}.geojson")
        if os.path.exists(out): continue
        p = dict(format="geojson", minlatitude=a, maxlatitude=b, minlongitude=c, maxlongitude=d,
                 minmagnitude=3, starttime=f"{y0}-01-01", endtime=f"{y1}-01-01", orderby="time-asc")
        for att in range(5):
            r = requests.get(URL, params=p, headers=UA, timeout=180)
            if r.ok: break
            time.sleep(10 * (att + 1))
        r.raise_for_status()
        open(out, "w").write(r.text)
        print(k, y0, len(r.json()["features"]), flush=True)
        time.sleep(2)
