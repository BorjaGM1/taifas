"""Resolve named places to Wikidata QIDs + coords (+capacity) via wbsearchentities, cached."""
import json, os, sys, time, urllib.parse
import requests
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from wd import RAW, UA, sparql, point, qid

CACHE = os.path.join(RAW, "wbsearch_cache.json")
cache = json.load(open(CACHE)) if os.path.exists(CACHE) else {}


def search(q, lang="es"):
    if q in cache:
        return cache[q]
    url = ("https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&limit=5"
           f"&language={lang}&uselang={lang}&search=" + urllib.parse.quote(q))
    for i in range(5):
        r = requests.get(url, headers={"User-Agent": UA}, timeout=30)
        if r.status_code == 429:
            time.sleep(5 * (i + 1)); continue
        r.raise_for_status(); break
    res = [[x["id"], x.get("label"), x.get("description")] for x in r.json().get("search", [])]
    cache[q] = res
    json.dump(cache, open(CACHE, "w"), ensure_ascii=False, indent=0)
    time.sleep(0.5)
    return res


def details(name, qids):
    vals = " ".join("wd:" + q for q in qids)
    rows = sparql(name, f"""
SELECT ?s ?sLabel ?coord ?cap WHERE {{ VALUES ?s {{ {vals} }}
  OPTIONAL {{ ?s wdt:P625 ?coord . }}
  OPTIONAL {{ ?s wdt:P1083 ?cap . }}
  SERVICE wikibase:label {{ bd:serviceParam wikibase:language "es,en". }} }}""")
    out = {}
    for x in rows:
        q = qid(x["s"]["value"])
        d = out.setdefault(q, {"label": x["sLabel"]["value"], "coords": [], "caps": []})
        c = point(x.get("coord", {}).get("value"))
        if c and c not in d["coords"]:
            d["coords"].append(c)
        if "cap" in x:
            cap = float(x["cap"]["value"])
            if cap not in d["caps"]:
                d["caps"].append(cap)
    return out


if __name__ == "__main__":
    for q in sys.argv[1:]:
        print(q, search(q))
