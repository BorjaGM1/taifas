"""Sunshine-hours pattern from NASA POWER (CERES, 1 deg) monthly clearness index, no quota needed.

Monthly ALLSKY_KT climatology is turned into relative sunshine with the Angstrom-Prescott relation
KT = a + b * S/S0 (a = 0.25, b = 0.50, FAO-56 defaults), times the astronomical day length S0 of each month at
the point's latitude. The absolute level is only indicative: calibrate_sun.py rescales it with AEMET normals.

Usage: python -I fetch_power_sun.py -> raw/climate/sun_power.json  [[lon, lat, region, hours_per_year], ...]
"""
import json, math, os, time
import requests

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, "raw", "climate")
URL = "https://power.larc.nasa.gov/api/temporal/climatology/regional"
UA = {"User-Agent": "taifas-hexmap/0.1 (educational project)"}
BOXES = [("peninsula", -10, -2.5, 35, 44), ("peninsula", -2.5, 5, 35, 44), ("canarias", -18.5, -13, 27.5, 29.5)]
MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]
MID_DOY = [15, 46, 74, 105, 135, 166, 196, 227, 258, 288, 319, 349]
DAYS = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
A, B = 0.25, 0.50


def day_length(lat, doy):
    decl = 0.409 * math.sin(2 * math.pi * doy / 365 - 1.39)
    x = max(-1.0, min(1.0, -math.tan(math.radians(lat)) * math.tan(decl)))
    return 24 / math.pi * math.acos(x)


def main():
    out = []
    for reg, lo0, lo1, la0, la1 in BOXES:
        cache = os.path.join(RAW, f"power_kt_{lo0}_{lo1}_{la0}_{la1}.json")
        if not os.path.exists(cache):
            p = {"parameters": "ALLSKY_KT", "community": "RE", "longitude-min": lo0, "longitude-max": lo1,
                 "latitude-min": la0, "latitude-max": la1, "format": "JSON"}
            for i in range(5):
                r = requests.get(URL, params=p, headers=UA, timeout=300)
                if r.status_code == 200 and "features" in r.json():
                    json.dump(r.json(), open(cache, "w")); break
                print("retry", r.status_code, r.text[:200], flush=True); time.sleep(30 * (i + 1))
            else:
                raise SystemExit("POWER failed for box " + str((lo0, lo1, la0, la1)))
        for f in json.load(open(cache))["features"]:
            lon, lat = f["geometry"]["coordinates"][:2]
            kt = f["properties"]["parameter"]["ALLSKY_KT"]
            if any(kt.get(m) is None or kt[m] < 0 for m in MONTHS):
                continue
            h = sum(DAYS[i] * day_length(lat, MID_DOY[i]) * min(1.0, max(0.0, (kt[m] - A) / B)) for i, m in enumerate(MONTHS))
            out.append([lon, lat, reg, round(h)])
    json.dump(out, open(os.path.join(RAW, "sun_power.json"), "w"))
    print("DONE", len(out), "POWER cells; hours range", min(o[3] for o in out), "-", max(o[3] for o in out))


if __name__ == "__main__":
    main()
