"""EFFIS (Copernicus EMS) MODIS/VIIRS burnt areas for Spain via WFS, per year layer; keep centroid+attrs."""
import json, os, time, requests
from shapely.geometry import shape
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, "raw", "climate")
UA = {"User-Agent": "taifas-hexmap/0.1 (educational project)"}
URL = "https://maps.effis.emergency.copernicus.eu/effis"
F = '<Filter><PropertyIsEqualTo><PropertyName>COUNTRY</PropertyName><Literal>ES</Literal></PropertyIsEqualTo></Filter>'
out_all = []
for year in range(2016, 2026):
    cache = os.path.join(RAW, f"effis_{year}.json")
    if not os.path.exists(cache):
        p = {"service": "WFS", "version": "1.1.0", "request": "GetFeature", "typename": f"ms:modis.ba.poly.{year}",
             "srsName": "EPSG:4326", "outputFormat": "application/json; subtype=geojson", "filter": F}
        for att in range(4):
            try:
                r = requests.get(URL, params=p, headers=UA, timeout=600)
                if r.ok: break
                print(year, "http", r.status_code, r.text[:200], flush=True)
            except Exception as e:
                print(year, "err", e, flush=True)
            time.sleep(20 * (att + 1))
        else:
            print(year, "FAILED"); continue
        feats = r.json()["features"]
        comp = []
        for f in feats:
            pr = f["properties"]
            try:
                c = shape(f["geometry"]).representative_point()
            except Exception:
                continue
            comp.append({"lon": round(c.x, 4), "lat": round(c.y, 4), "date": pr.get("FIREDATE"), "ha": pr.get("AREA_HA"),
                         "prov": pr.get("PROVINCE"), "commune": pr.get("COMMUNE"), "class": pr.get("CLASS")})
        json.dump(comp, open(cache, "w"), ensure_ascii=False)
        print(year, len(feats), flush=True)
        time.sleep(3)
