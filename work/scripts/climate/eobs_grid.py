"""E-OBS v31.0e 0.25deg daily tx/tn/rr -> per-cell 2015-2024 stats for cells touching Spanish territory."""
import os, sys, json, datetime
import numpy as np, h5py
from shapely.geometry import box, Point
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lattice import spain_geom, RAW
EO = os.path.join(RAW, "eobs")
WINDOWS = [(-9.6, 4.6, 35.0, 44.0), (-18.5, -13.2, 27.4, 29.6)]
T0, T1 = datetime.date(2015, 1, 1), datetime.date(2024, 12, 31)

def read(var, ilat, ilon, it):
    f = h5py.File(os.path.join(EO, f"{var}.nc"), "r"); v = f[var]
    a = v[it[0]:it[1], ilat[0]:ilat[1], ilon[0]:ilon[1]].astype(np.float32)
    a[a == v.attrs["_FillValue"][0]] = np.nan
    return a * float(v.attrs["scale_factor"][0]) + float(v.attrs["add_offset"][0])

def main():
    g = spain_geom()
    f = h5py.File(os.path.join(EO, "tx.nc"), "r")
    lon, lat, tm = f["longitude"][:], f["latitude"][:], f["time"][:]
    base = datetime.date(1950, 1, 1)
    dates = [base + datetime.timedelta(days=int(d)) for d in tm]
    sel = [i for i, d in enumerate(dates) if T0 <= d <= T1]
    it = (sel[0], sel[-1] + 1); dd = dates[it[0]:it[1]]
    mon = np.array([d.month for d in dd]); nyears = T1.year - T0.year + 1
    out = []
    for (x0, x1, y0, y1) in WINDOWS:
        ix = np.where((lon >= x0) & (lon <= x1))[0]; iy = np.where((lat >= y0) & (lat <= y1))[0]
        ilon, ilat = (ix[0], ix[-1] + 1), (iy[0], iy[-1] + 1)
        tx = read("tx", ilat, ilon, it); tn = read("tn", ilat, ilon, it); rr = read("rr", ilat, ilon, it)
        for j, la in enumerate(lat[ilat[0]:ilat[1]]):
            for i, lo in enumerate(lon[ilon[0]:ilon[1]]):
                cell = box(lo - 0.125, la - 0.125, lo + 0.125, la + 0.125)
                if not cell.intersects(g): continue
                inter = cell.intersection(g)
                if inter.area < 0.005 * cell.area: continue
                a, b, c = tx[:, j, i], tn[:, j, i], rr[:, j, i]
                if min(np.isfinite(a).mean(), np.isfinite(b).mean(), np.isfinite(c).mean()) < 0.9: continue
                p = Point(lo, la)
                if not g.contains(p):
                    p = inter.representative_point()
                reg = ("canarias" if la < 30 else "baleares" if (lo > 1.0 and la < 40.3) else
                       "ceuta" if (la < 36 and lo < -4.5) else "melilla" if la < 35.6 else "peninsula")
                out.append([round(p.x, 4), round(p.y, 4), reg, {
                    "tmaxJul": float(np.nanmean(a[mon == 7])), "tminJan": float(np.nanmean(b[mon == 1])),
                    "precipYear": float(np.nanmean(c) * 365.25),
                    "hotDays": float(np.sum(a >= 35) / np.isfinite(a).sum() * 365.25),
                    "frostDays": float(np.sum(b < 0) / np.isfinite(b).sum() * 365.25),
                    "cell": [float(lo), float(la)], "landfrac": round(inter.area / cell.area, 3)}])
    json.dump(out, open(os.path.join(RAW, "eobs_cells.json"), "w"))
    from collections import Counter
    print(len(out), Counter(o[2] for o in out))

if __name__ == "__main__":
    main()
