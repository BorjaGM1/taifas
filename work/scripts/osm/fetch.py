"""Fetch OSM POI layers for Spain via Overpass (CSV/TSV), cache in raw/osm/<layer>.tsv."""
import os, sys, time, requests
WORK = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(WORK, "raw", "osm")
UA = {"User-Agent": "taifas-hexmap/0.1 (educational project)"}
MIRRORS = ["https://maps.mail.ru/osm/tools/overpass/api/interpreter",
           "https://overpass-api.de/api/interpreter",
           "https://overpass.kumi.systems/api/interpreter",
           "https://overpass.private.coffee/api/interpreter"]

# layer -> (selectors, extra tag columns)
LAYERS = {
 "bars": (['nwr["amenity"~"^(bar|pub|biergarten)$"]'], ["name", "amenity"]),
 "cafes": (['nwr["amenity"="cafe"]'], []),
 "restaurants": (['nwr["amenity"="restaurant"]'], []),
 "churches": (['nwr["amenity"="place_of_worship"]["religion"="christian"]'], ["name"]),
 "cathedrals": (['nwr["building"="cathedral"]'], ["name"]),
 "monasteries": (['nwr["amenity"="monastery"]', 'nwr["historic"="monastery"]', 'nwr["building"="monastery"]'], ["name"]),
 "castles": (['nwr["historic"="castle"]'], ["name", "castle_type"]),
 "airports": (['nwr["aeroway"="aerodrome"]["iata"]'], ["name", "iata"]),
 "ports": (['nwr["landuse"="port"]', 'nwr["industrial"="port"]', 'nwr["harbour"="yes"]["leisure"!="marina"]'], ["name", "harbour:category", "seamark:harbour:category", "landuse", "industrial"]),
 "marinas": (['nwr["leisure"="marina"]'], ["name"]),
 "powerplants": (['nwr["power"="plant"]'], ["name", "plant:source", "plant:output:electricity"]),
 "windTurbines": (['node["power"="generator"]["generator:source"="wind"]'], []),
 "universities": (['nwr["amenity"="university"]'], ["name"]),
 "stadiums": (['nwr["leisure"="stadium"]'], ["name", "capacity"]),
 "military": (['nwr["landuse"="military"]', 'nwr["military"~"^(base|barracks|naval_base|airfield)$"]'], ["name", "military", "landuse"]),
 "roundabouts": (['way["junction"="roundabout"]'], []),
 "mercadona": (['nwr["shop"="supermarket"]["brand"~"^mercadona$",i]', 'nwr["shop"="supermarket"]["name"~"mercadona",i]'], ["name"]),
 "lidl": (['nwr["shop"="supermarket"]["brand"~"^lidl$",i]', 'nwr["shop"="supermarket"]["name"~"^lidl",i]'], ["name"]),
 "lighthouses": (['nwr["man_made"="lighthouse"]'], ["name"]),
 "mines": (['nwr["landuse"="quarry"]', 'nwr["man_made"="mineshaft"]'], ["name", "resource", "landuse", "man_made"]),
 "beaches": (['nwr["natural"="beach"]["name"]'], ["name", "blue_flag"]),
 "bullrings": (['nwr["building"="bullring"]', 'nwr["leisure"="bullring"]', 'nwr["sport"="bullfighting"]'], ["name", "building", "leisure"]),
 "museums": (['nwr["tourism"="museum"]'], ["name"]),
}

# Peninsula+Baleares+Ceuta+Melilla split 4x3, plus Canarias: (s, w, n, e)
TILES = [(35.1 + i * 2.95, -9.5 + j * 3.5, 35.1 + (i + 1) * 2.95, -9.5 + (j + 1) * 3.5) for i in range(3) for j in range(4)]
TILES.append((27.4, -18.4, 29.6, -13.2))

def build(layer, bbox=None):
    sels, cols = LAYERS[layer]
    colspec = ",".join(["::type", "::id", "::lon", "::lat"] + ['"%s"' % c for c in cols])
    bb = "(%.2f,%.2f,%.2f,%.2f)" % bbox if bbox else ""
    body = "".join(f"{s}{bb}(area.es);" for s in sels)
    return (f'[out:csv({colspec};true;"\\t")][timeout:600][maxsize:536870912];'
            f'area["ISO3166-1"="ES"]["admin_level"="2"]->.es;({body});out center;')

def query(q, tries, tag):
    for attempt in range(tries):
        url = MIRRORS[attempt % 2]  # kumi/private.coffee hung or 504ed on 2026-11-26
        try:
            t = time.time()
            r = requests.post(url, data={"data": q}, headers=UA, timeout=660)
            txt = r.content.decode("utf-8", "replace")
            if r.status_code == 200 and txt.startswith("@type"):
                print(tag, "ok", txt.count("\n") - 1, "rows", url, round(time.time() - t), "s", flush=True)
                return txt
            print(tag, "bad", r.status_code, url, round(time.time() - t), "s", txt[:120].replace("\n", " "), flush=True)
        except Exception as e:
            print(tag, "err", url, e, flush=True)
        time.sleep(10 * (attempt + 1))
    return None

def fetch(layer):
    path = os.path.join(RAW, layer + ".tsv")
    if os.path.exists(path) and os.path.getsize(path) > 0:
        print(layer, "cached", flush=True); return True
    txt = query(build(layer), 2, layer)
    if txt is None:  # split into bbox tiles
        parts = []
        for k, bb in enumerate(TILES):
            tp = os.path.join(RAW, "tiles", f"{layer}.{k}.tsv")
            if os.path.exists(tp):
                parts.append(open(tp, encoding="utf-8").read()); continue
            t = query(build(layer, bb), 8, f"{layer}[{k}]")
            if t is None:
                print(layer, "FAILED tile", k, flush=True); return False
            os.makedirs(os.path.dirname(tp), exist_ok=True)
            open(tp, "w", encoding="utf-8").write(t); parts.append(t); time.sleep(3)
        txt = parts[0].split("\n", 1)[0] + "\n" + "".join(p.split("\n", 1)[1] for p in parts)
    open(path, "w", encoding="utf-8").write(txt)
    return True

if __name__ == "__main__":
    os.makedirs(RAW, exist_ok=True)
    layers = sys.argv[1:] or list(LAYERS)
    failed = []
    for l in layers:
        if not fetch(l): failed.append(l)
        time.sleep(5)
    print("FAILED:", failed)
    # a layer that did not arrive must stop the rebuild: osm/build.py would write the data without it (no wind
    # turbines, no power plants) and nothing downstream would complain. What did arrive is cached: run it again.
    if failed:
        sys.exit("Overpass did not answer for: " + ", ".join(failed) + ". Run the step again; the layers that arrived are cached.")
