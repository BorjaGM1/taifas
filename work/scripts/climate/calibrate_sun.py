"""Sunshine hours per year for the sun lens: Open-Meteo (ERA5) pattern calibrated with AEMET station normals 1991-2020.

ERA5 overestimates sunshine (~25-40 %, more on cloudy coasts and islands), so its absolute values cannot be used,
but its spatial pattern is dense. AEMET normals are the reference but only ~100 stations measure sunshine.
Method: ratio = AEMET / OM at every station (OM interpolated to the station), the ratio is interpolated (IDW,
relaxing to the median ratio far from stations) and applied to every OM lattice point. Leave-one-out errors
for station-only IDW, OM x median ratio, and OM x ratio field are printed; the best one is written.

Inputs : raw/climate/aemet_sun.json (fetch_aemet_sun.py), raw/climate/sun_om.json (fetch_sun.py, optional),
         out/climate.json points.sunGrid (older OM sunshine for the south and islands, used if sun_om.json is missing)
Output : out/sun.json {"points": [[lon, lat, hours], ...], "method", "stations", "loo_mae_h", ...}
"""
import json, os, sys
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import vintage

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, "raw", "climate"); OUT = os.path.join(ROOT, "out")


def idw(px, py, pv, qx, qy, k=6, p=2, relax_km=None, base=None):
    px, py, pv, qx, qy = map(np.asarray, (px, py, pv, qx, qy))
    la = qy[:, None]
    dx = (qx[:, None] - px[None, :]) * np.cos(np.radians(la)) * 111.2
    dy = (la - py[None, :]) * 111.2
    d = np.sqrt(dx * dx + dy * dy)
    k = min(k, len(pv))
    nn = np.argsort(d, 1)[:, :k]
    dn = np.take_along_axis(d, nn, 1)
    w = 1.0 / (dn + 1.0) ** p
    if relax_km is not None:  # far from every station the field relaxes to `base`
        wb = (dn.min(1) / relax_km) ** 2 * w.max(1)
        return ((w * pv[nn]).sum(1) + wb * base) / (w.sum(1) + wb)
    return (w * pv[nn]).sum(1) / w.sum(1)


def main():
    st = json.load(open(os.path.join(RAW, "aemet_sun.json")))
    st = [s for s in st if 1000 < s["hours"] < 4000]
    sx = np.array([s["lon"] for s in st]); sy = np.array([s["lat"] for s in st]); sh = np.array([s["hours"] for s in st], float)
    print(len(st), "AEMET stations with sunshine normals")

    # pattern source: --pattern om | power (default: vintage.SUN_PATTERN, the one the published data uses)
    want = sys.argv[sys.argv.index("--pattern") + 1] if "--pattern" in sys.argv else vintage.SUN_PATTERN
    om_path, pw_path = os.path.join(RAW, "sun_om.json"), os.path.join(RAW, "sun_power.json")
    near_km = 45
    if want in (None, "om") and os.path.exists(om_path):
        om = [p for p in json.load(open(om_path)) if p[3] is not None]; om_src = "Open-Meteo 2023 (ERA5)"; pattern = "om"
    elif want in (None, "power") and os.path.exists(pw_path):
        om = json.load(open(pw_path)); om_src = "NASA POWER (CERES, 1°)"; pattern = "power"; near_km = 80
    else:
        om = json.load(open(os.path.join(OUT, "climate.json")))["points"]["sunGrid"]["items"]; om_src = "Open-Meteo sunGrid (sur e islas)"; pattern = "om"
    ox = np.array([p[0] for p in om]); oy = np.array([p[1] for p in om]); ov = np.array([p[3] for p in om], float)
    print(len(om), "OM points from", om_src)

    # OM at stations, only where an OM point is close (otherwise the station has no OM counterpart)
    la = sy[:, None]
    dmin = np.sqrt(((sx[:, None] - ox[None, :]) * np.cos(np.radians(la))) ** 2 + (la - oy[None, :]) ** 2).min(1) * 111.2
    near = dmin < near_km
    om_st = idw(ox, oy, ov, sx, sy, k=4)
    ratio = sh / om_st
    r0 = float(np.median(ratio[near])) if near.any() else None
    print(f"stations near OM: {near.sum()}, median AEMET/OM ratio {r0:.3f}, IQR {np.percentile(ratio[near], 25):.3f}-{np.percentile(ratio[near], 75):.3f}")

    n = len(st); err = {"station_idw": [], "om_x_median": [], "om_x_ratiofield": [], "pattern_linear": []}
    for i in range(n):
        m = np.arange(n) != i
        err["station_idw"].append(idw(sx[m], sy[m], sh[m], sx[i:i + 1], sy[i:i + 1])[0] - sh[i])
        if near[i]:
            mm = m & near
            r0i = np.median(ratio[mm])
            err["om_x_median"].append(om_st[i] * r0i - sh[i])
            rf = idw(sx[mm], sy[mm], ratio[mm], sx[i:i + 1], sy[i:i + 1], relax_km=150, base=r0i)[0]
            err["om_x_ratiofield"].append(om_st[i] * rf - sh[i])
            b1, a1 = np.polyfit(om_st[mm], sh[mm], 1)  # hours = a + b * pattern, one fit for all of Spain
            err["pattern_linear"].append(a1 + b1 * om_st[i] - sh[i])
    mae = {k: round(float(np.mean(np.abs(v))), 1) for k, v in err.items() if v}
    # compare on the same stations (those near OM)
    mae_near = {"station_idw": round(float(np.mean(np.abs(np.array(err["station_idw"])[near]))), 1)} if near.any() else {}
    print("leave-one-out MAE (h/year):", mae, "| station_idw on the same stations:", mae_near)

    rf_om = idw(sx[near], sy[near], ratio[near], ox, oy, relax_km=150, base=r0)
    cal = ov * rf_om
    best = min(("pattern_linear", "om_x_ratiofield", "station_idw"), key=lambda k: mae_near.get(k, mae.get(k, 1e9)) if k == "station_idw" else mae.get(k, 1e9))
    if near.sum() < 0.8 * len(st):
        best = "station_idw"  # the pattern does not cover the country: stations only
    fit = None
    if best == "pattern_linear":
        # residuals at stations do not interpolate (LOO says so), so the calibrated grid alone, no station bullseyes
        b1, a1 = np.polyfit(om_st[near], sh[near], 1); fit = [round(float(a1), 1), round(float(b1), 4)]
        pts = [[round(float(x), 4), round(float(y), 4), round(float(a1 + b1 * v))] for x, y, v in zip(ox, oy, ov)]
        method = f"{om_src} calibrado con normales AEMET 1991-2020 (ajuste lineal único)"
    elif best == "om_x_ratiofield":
        # OM lattice calibrated + the stations themselves (they are the truth where they are)
        pts = [[round(float(x), 4), round(float(y), 4), round(float(v))] for x, y, v in zip(ox, oy, cal)]
        pts += [[float(x), float(y), float(v)] for x, y, v in zip(sx, sy, sh)]
        method = f"{om_src} calibrado con normales AEMET 1991-2020 (factor interpolado entre estaciones)"
    else:
        best = "station_idw"
        pts = [[float(x), float(y), float(v)] for x, y, v in zip(sx, sy, sh)]
        method = "Normales AEMET 1991-2020 interpoladas entre estaciones"
    json.dump({"points": pts, "method": method, "best": best, "pattern": pattern, "patternSource": om_src, "stations": len(st), "omPoints": len(om),
               "ratioMedian": r0, "linearFit": fit, "loo_mae_h": mae, "loo_mae_station_idw_near": mae_near},
              open(os.path.join(OUT, "sun.json"), "w"))
    print("->", best, len(pts), "points; range", round(min(p[2] for p in pts)), "-", round(max(p[2] for p in pts)))


if __name__ == "__main__":
    main()
