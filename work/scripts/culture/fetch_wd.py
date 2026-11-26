"""Fetch Wikidata layers: muni coords, UNESCO, BIC counts, LaLiga stadiums, DO wine."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from wd import sparql

which = sys.argv[1:] or ["munis", "unesco", "bic", "do"]

if "munis" in which:
    rows = sparql("munis", """
SELECT ?m ?ine ?coord WHERE {
  ?m wdt:P772 ?ine .
  OPTIONAL { ?m wdt:P625 ?coord . }
}""")
    print("munis rows", len(rows))

if "unesco" in which:
    rows = sparql("unesco", """
SELECT ?s ?sLabel ?coord ?parent ?parentLabel ?inst ?instLabel ?start ?crit WHERE {
  ?s p:P1435 ?st . ?st ps:P1435 wd:Q9259 .
  ?s wdt:P17 wd:Q29 .
  OPTIONAL { ?s wdt:P625 ?coord . }
  OPTIONAL { ?st pq:P580 ?start . }
  OPTIONAL { ?s wdt:P361 ?parent . ?parent wdt:P1435 wd:Q9259 . }
  OPTIONAL { ?s wdt:P757 ?whs . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "es,en". }
}""")
    print("unesco rows", len(rows))
    rows = sparql("unesco_ids", """
SELECT ?s ?sLabel ?whs ?coord ?parent WHERE {
  ?s wdt:P757 ?whs .
  ?s wdt:P17 wd:Q29 .
  OPTIONAL { ?s wdt:P625 ?coord . }
  OPTIONAL { ?s wdt:P361 ?parent . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "es,en". }
}""")
    print("unesco_ids rows", len(rows))

if "bic" in which:
    # count per municipality, via P131 directly or one level up
    for pref, path in [("bic_direct", "wdt:P131"), ("bic_up", "wdt:P131/wdt:P131")]:
        rows = sparql(pref, f"""
SELECT ?ine (COUNT(DISTINCT ?b) AS ?n) WHERE {{
  ?b wdt:P1435 wd:Q23712 .
  ?b {path} ?m .
  ?m wdt:P772 ?ine .
}} GROUP BY ?ine""")
        print(pref, len(rows))

if "do" in which:
    rows = sparql("do_wine", """
SELECT ?d ?dLabel ?inst ?coord ?admin ?adminLabel WHERE {
  VALUES ?inst { wd:Q3075810 wd:Q1814214 wd:Q5297016 wd:Q102240547 }
  ?d wdt:P31 ?inst .
  OPTIONAL { ?d wdt:P625 ?coord . }
  OPTIONAL { ?d wdt:P131 ?admin . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "es,en". }
}""")
    print("do_wine rows", len(rows))
