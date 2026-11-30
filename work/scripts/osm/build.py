"""Build work/out/osm.json + osm.md from cached Overpass TSVs in raw/osm/."""
import os, re, io, json, csv, sys, datetime
WORK = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(WORK, "raw", "osm"); OUT = os.path.join(WORK, "out")
csv.field_size_limit(10**7)

def rows(layer):
    p = os.path.join(RAW, layer + ".tsv")
    if not os.path.exists(p): return None
    seen = set(); out = []
    txt = open(p, encoding="utf-8").read()
    try: txt = txt.encode("latin-1").decode("utf-8")  # repair files saved via requests' latin-1 guess
    except (UnicodeEncodeError, UnicodeDecodeError): pass
    if True:
        for r in csv.DictReader(io.StringIO(txt, newline=""), delimiter="\t", quoting=csv.QUOTE_NONE):
            k = (r["@type"], r["@id"])
            if k in seen: continue
            seen.add(k)
            try: lon, lat = float(r["@lon"]), float(r["@lat"])
            except (ValueError, TypeError): continue
            r["_lon"], r["_lat"] = round(lon, 4), round(lat, 4)
            out.append(r)
    return out

def cluster(rs, dist_m=60.0):
    """Merge points closer than dist_m (single-linkage via grid hash); returns rows at cluster centroids."""
    import math
    parent = list(range(len(rs)))
    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]; i = parent[i]
        return i
    xy = [(float(r["@lon"]) * 111320 * math.cos(math.radians(float(r["@lat"]))), float(r["@lat"]) * 110540) for r in rs]
    grid = {}
    for i, (x, y) in enumerate(xy):
        grid.setdefault((int(x // dist_m), int(y // dist_m)), []).append(i)
    for (gx, gy), idx in grid.items():
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for j in grid.get((gx + dx, gy + dy), ()):
                    for i in idx:
                        if i < j and (xy[i][0] - xy[j][0]) ** 2 + (xy[i][1] - xy[j][1]) ** 2 <= dist_m ** 2:
                            parent[find(i)] = find(j)
    groups = {}
    for i in range(len(rs)): groups.setdefault(find(i), []).append(i)
    out = []
    for g in groups.values():
        lon = sum(float(rs[i]["@lon"]) for i in g) / len(g); lat = sum(float(rs[i]["@lat"]) for i in g) / len(g)
        out.append({"_lon": round(lon, 4), "_lat": round(lat, 4)})
    return out

def s(v):
    v = (v or "").strip()
    return v or None

def num(v):
    v = (v or "").strip()
    if not re.fullmatch(r"\d[\d\s.,]*", v): return None
    return int(re.sub(r"\D", "", v))

UNIT = {"w": 1e-6, "kw": 1e-3, "kwp": 1e-3, "mw": 1, "mwp": 1, "gw": 1e3, "gwp": 1e3}
def mw(v):
    v = (v or "").strip().lower()
    m = re.fullmatch(r"([\d]+(?:[.,]\d+)?)\s*([kmg]?wp?)", v)
    if not m: return None
    x = float(m.group(1).replace(",", ".")) * UNIT[m.group(2)]
    return float(f"{x:.4g}")

def src(v):
    v = (v or "").strip().lower()
    return v or None

CATH = re.compile(r"\b(con)?catedral\b|\bcathedral\b|\bkatedral", re.I)
LAYERS = {}  # key -> (label, fields, rowfn, desc)
def L(key, label, fields, fn=None, desc="", filt=None, tsv=None):
    LAYERS[key] = dict(label=label, fields=fields, fn=fn, desc=desc, filt=filt, tsv=tsv or key)

L("bars", "Bares, pubs y cervecerías", ["name"], lambda r: [s(r["name"])], "amenity=bar|pub|biergarten")
L("cafes", "Cafeterías", [], None, "amenity=cafe (solo coordenadas)")
L("restaurants", "Restaurantes", [], None, "amenity=restaurant (solo coordenadas)")
L("churches", "Iglesias y templos cristianos", ["name"], lambda r: [s(r["name"])], "amenity=place_of_worship + religion=christian")
L("cathedrals", "Catedrales", ["name"], lambda r: [s(r["name"])], "building=cathedral o place_of_worship con nombre ~ (Con)catedral/Katedral")
L("monasteries", "Monasterios", ["name"], lambda r: [s(r["name"])], "amenity=monastery | historic=monastery | building=monastery")
L("castles", "Castillos", ["name", "castle_type"], lambda r: [s(r["name"]), s(r["castle_type"])], "historic=castle")
L("airports", "Aeropuertos (con código IATA)", ["name", "iata"], lambda r: [s(r["name"]), s(r["iata"])], "aeroway=aerodrome + iata")
L("ports", "Puertos (con nombre)", ["name", "category"],
  lambda r: [s(r["name"]), s(r["harbour:category"]) or s(r["seamark:harbour:category"])],
  "landuse=port | industrial=port | harbour=yes (sin marinas), solo con nombre", filt=lambda r: s(r["name"]))
L("marinas", "Puertos deportivos", ["name"], lambda r: [s(r["name"])], "leisure=marina")
L("powerplants", "Centrales eléctricas", ["name", "source", "mw"],
  lambda r: [s(r["name"]), src(r["plant:source"]), mw(r["plant:output:electricity"])], "power=plant; mw de plant:output:electricity")
L("solarFarms", "Plantas solares", ["name", "mw"], lambda r: [s(r["name"]), mw(r["plant:output:electricity"])],
  "power=plant + plant:source contiene solar", filt=lambda r: "solar" in (r["plant:source"] or "").lower(), tsv="powerplants")
L("windTurbines", "Aerogeneradores", [], None, "power=generator + generator:source=wind (solo coordenadas)")
L("universities", "Universidades", ["name"], lambda r: [s(r["name"])], "amenity=university")
L("stadiums", "Estadios", ["name", "capacity"], lambda r: [s(r["name"]), num(r["capacity"])], "leisure=stadium")
L("military", "Zonas e instalaciones militares", ["name", "kind"],
  lambda r: [s(r["name"]), s(r["military"]) or s(r["landuse"])], "landuse=military | military=base|barracks|naval_base|airfield")
L("roundabouts", "Rotondas", [], None, "junction=roundabout; tramos de vía a < 60 m fusionados en una rotonda (solo coordenadas)")
L("mercadona", "Mercadonas", ["name"], lambda r: [s(r["name"])], "shop=supermarket + brand/name ~ Mercadona")
L("lidl", "Lidl", ["name"], lambda r: [s(r["name"])], "shop=supermarket + brand/name ~ Lidl")
L("lighthouses", "Faros", ["name"], lambda r: [s(r["name"])], "man_made=lighthouse")
L("mines", "Minas y canteras", ["name", "kind", "resource"],
  lambda r: [s(r["name"]), "cantera" if r["landuse"] == "quarry" else "pozo minero", s(r["resource"])], "landuse=quarry | man_made=mineshaft")
L("beaches", "Playas (con nombre)", ["name"], lambda r: [s(r["name"])], "natural=beach con nombre")
L("bullrings", "Plazas de toros", ["name"], lambda r: [s(r["name"])], "building=bullring | leisure=bullring | sport=bullfighting")
L("museums", "Museos", ["name"], lambda r: [s(r["name"])], "tourism=museum")

def main():
    # the date of the Overpass answers in the cache, not of this run: rebuilding from the cache must not claim a new query
    today = datetime.date.fromtimestamp(max(os.path.getmtime(os.path.join(RAW, f)) for f in os.listdir(RAW))).isoformat()
    out = {"name": "osm",
           "sources": [{"id": "osm", "name": "OpenStreetMap (consulta Overpass API, " + today + ")",
                        "publisher": "© OpenStreetMap contributors", "url": "https://www.openstreetmap.org/copyright",
                        "license": "ODbL 1.0", "year": int(today[:4]),
                        "note": "Datos © colaboradores de OpenStreetMap, disponibles bajo la Open Database License (ODbL). "
                                "Cobertura dependiente del mapeo voluntario: los recuentos son un mínimo, no un censo.",
                        "curated": False}],
           "fields": {}, "muni": {}, "prov": {}, "ccaa": {}, "points": {}, "notes": []}
    md = ["# osm — puntos de interés de OpenStreetMap", "",
          "Fuente: © OpenStreetMap contributors (ODbL), vía Overpass API, " + today + ". Área: ISO3166-1=ES (incluye Baleares, Canarias, Ceuta, Melilla).", "",
          "| capa | items | con nombre | descripción |", "|---|---:|---:|---|"]
    for key, d in LAYERS.items():
        rs = rows(d["tsv"])
        if rs is None:
            out["notes"].append(f"Capa '{key}': la consulta Overpass falló; capa omitida.")
            md.append(f"| {key} | FALLÓ | | {d['desc']} |"); continue
        if key == "cathedrals":  # add christian places of worship whose name says cathedral
            ch = rows("churches") or []
            ids = {(r["@type"], r["@id"]) for r in rs}
            rs = rs + [r for r in ch if CATH.search(r["name"] or "") and (r["@type"], r["@id"]) not in ids]
        if d["filt"]: rs = [r for r in rs if d["filt"](r)]
        if key == "roundabouts":
            nways = len(rs); rs = cluster(rs)
            out["notes"].append(f"roundabouts: {nways} vías OSM junction=roundabout agrupadas en {len(rs)} rotondas estimadas (fusión de tramos a < 60 m).")
        items = [[r["_lon"], r["_lat"]] + (d["fn"](r) if d["fn"] else []) for r in rs]
        items.sort(key=lambda it: (it[0], it[1]))
        if not items:
            out["notes"].append(f"Capa '{key}': sin resultados en OSM; capa omitida.")
            md.append(f"| {key} | 0 | | {d['desc']} |"); continue
        named = sum(1 for it in items if len(it) > 2 and it[2]) if "name" in d["fields"] else None
        out["points"][key] = {"label": d["label"], "source": "osm", "fields": d["fields"],
                              "desc": d["desc"], "items": items}
        extra = ""
        if key == "powerplants":
            extra = f"; con MW: {sum(1 for it in items if it[4] is not None)}"
        if key == "beaches":
            nbf = sum(1 for r in rs if (r["blue_flag"] or "").strip().lower() == "yes")
            out["notes"].append(f"beaches: solo {nbf} playas llevan blue_flag=yes en OSM; campo bandera azul omitido (usar listado oficial ADEAC si se quiere).")
        if key == "stadiums":
            extra = f"; con aforo: {sum(1 for it in items if it[3] is not None)}"
        if key == "castles":
            extra = f"; con castle_type: {sum(1 for it in items if it[3])}"
        md.append(f"| {key} | {len(items)} | {'' if named is None else named} | {d['desc'].replace('|', '\\|')}{extra} |")
    out["notes"] += [
        "Ítems sin nombre llevan name=null. Capas cafes, restaurants, windTurbines y roundabouts son solo [lon, lat] (fields vacío).",
        "Coordenadas: nodo o centro (out center) de vías/relaciones, redondeadas a 4 decimales.",
        "mw: parseado de plant:output:electricity (W/kW/MW/GW); valores sin unidad o 'yes' quedan null.",
    ]
    md += ["", "## Notas", ""] + ["- " + n for n in out["notes"]]
    json.dump(out, open(os.path.join(OUT, "osm.json"), "w"), ensure_ascii=False, separators=(",", ":"))
    open(os.path.join(OUT, "osm.md"), "w").write("\n".join(md) + "\n")
    print("\n".join(md))
    print("size MB", round(os.path.getsize(os.path.join(OUT, "osm.json")) / 1e6, 2))

if __name__ == "__main__":
    main()
