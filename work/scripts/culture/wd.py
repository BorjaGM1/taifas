"""Small cached Wikidata SPARQL helper for the culture agent."""
import hashlib, json, os, sys, time
import requests

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.abspath(os.path.join(HERE, "..", "..", "raw", "culture"))
os.makedirs(RAW, exist_ok=True)
UA = "taifas-hexmap/0.1 (educational project)"
EP = "https://query.wikidata.org/sparql"


def sparql(name, query, tries=6):
    path = os.path.join(RAW, f"wd_{name}.json")
    if os.path.exists(path):
        with open(path) as f:
            return json.load(f)
    wait = 5
    for i in range(tries):
        try:
            r = requests.post(EP, data={"query": query, "format": "json"},
                              headers={"User-Agent": UA, "Accept": "application/sparql-results+json"},
                              timeout=90)
            if r.status_code == 429 or r.status_code >= 500:
                ra = r.headers.get("Retry-After")
                w = int(ra) if ra and ra.isdigit() else wait
                print(f"[{name}] HTTP {r.status_code}, sleeping {w}s", file=sys.stderr)
                time.sleep(w); wait *= 2; continue
            r.raise_for_status()
            data = r.json()["results"]["bindings"]
            with open(path, "w") as f:
                json.dump(data, f)
            time.sleep(2)
            return data
        except (requests.RequestException, ValueError) as e:
            print(f"[{name}] error {e}, sleeping {wait}s", file=sys.stderr)
            time.sleep(wait); wait *= 2
    raise RuntimeError(f"query {name} failed")


def v(row, k):
    x = row.get(k)
    return x["value"] if x else None


def point(wkt):
    # "Point(lon lat)"
    if not wkt or not wkt.startswith("Point("):
        return None
    a, b = wkt[6:-1].split()
    return float(a), float(b)


def qid(uri):
    return uri.rsplit("/", 1)[-1] if uri else None
