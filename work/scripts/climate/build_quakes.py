"""Merge USGS (primary) + EMSC (fills post-2010 gap) M>=3 events near Spanish territory; dedupe."""
import json, os, glob, time, math, datetime
from shapely.geometry import Point
from shapely.prepared import prep
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lattice import spain_geom, RAW

def load():
    ev = []
    for f in sorted(glob.glob(os.path.join(RAW, "usgs_*.geojson"))):
        for ft in json.load(open(f))["features"]:
            p = ft["properties"]; lon, lat, dep = ft["geometry"]["coordinates"]
            if p.get("mag") is None: continue
            ev.append(dict(src="usgs", t=p["time"] / 1000, lon=lon, lat=lat, depth=dep, mag=p["mag"], place=p.get("place") or ""))
    for f in ["emsc_pen.txt", "emsc_can.txt"]:
        for line in open(os.path.join(RAW, f), encoding="utf-8"):
            if line.startswith("#") or not line.strip(): continue
            c = line.rstrip("\n").split("|")
            try:
                t = datetime.datetime.fromisoformat(c[1].replace("Z", "+00:00")).timestamp()
                ev.append(dict(src="emsc", t=t, lon=float(c[3]), lat=float(c[2]), depth=float(c[4]) if c[4] else None,
                               mag=float(c[10]), place=c[12].strip().title()))
            except Exception:
                continue
    return ev

def main():
    g = spain_geom()
    near = prep(g.buffer(0.5))
    ev = [e for e in load() if e["mag"] >= 3.0 and near.contains(Point(e["lon"], e["lat"]))]
    usgs = sorted([e for e in ev if e["src"] == "usgs"], key=lambda e: e["t"])
    ts = [e["t"] for e in usgs]
    import bisect
    keep = list(usgs); dup = 0
    for e in (e for e in ev if e["src"] == "emsc"):
        i = bisect.bisect_left(ts, e["t"] - 90); isdup = False
        while i < len(ts) and ts[i] <= e["t"] + 90:
            u = usgs[i]
            if math.hypot(u["lon"] - e["lon"], (u["lat"] - e["lat"])) < 0.6: isdup = True; break
            i += 1
        if isdup: dup += 1
        else: keep.append(e)
    keep.sort(key=lambda e: -e["mag"])
    items = [[round(e["lon"], 3), round(e["lat"], 3), e["place"], round(e["mag"], 1),
              time.gmtime(e["t"]).tm_year, None if e["depth"] is None else round(e["depth"], 1)] for e in keep]
    stats = dict(usgs=len(usgs), emsc_added=len(keep) - len(usgs), emsc_dupes=dup, total=len(items),
                 m5=sum(1 for e in keep if e["mag"] >= 5), maxmag=items[0][3] if items else None, top=items[:5])
    json.dump(dict(items=items, stats=stats), open(os.path.join(RAW, "quakes_built.json"), "w"), ensure_ascii=False)
    print(json.dumps(stats, ensure_ascii=False))

if __name__ == "__main__":
    main()
