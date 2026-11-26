"""Assemble work/out/climate.json and climate.md from cached intermediate data."""
import json, os, glob, sys, collections
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, "raw", "climate"); OUT = os.path.join(ROOT, "out")
TAG = sys.argv[1] if len(sys.argv) > 1 else "2015-01-01_2024-12-31_b10"
EXTRA_TAGS = sys.argv[2:]  # fallback tags (e.g. shorter period) for points missing from TAG
REG = {"peninsula": "Península", "baleares": "Baleares", "canarias": "Canarias", "ceuta": "Ceuta", "melilla": "Melilla"}

def sig(x, nd=1):
    return None if x is None or x != x else round(x, nd)

def load_om():
    got = {}
    for f in sorted(glob.glob(os.path.join(RAW, "om_batches", "2015-01-01_2024-12-31_*.json"))):
        for lon, lat, reg, a in json.load(open(f)):
            if a.get("valid", 0) >= 0.9: got[(lon, lat)] = (reg, a)
    return got

def main():
    notes = []
    eobs = json.load(open(os.path.join(RAW, "eobs_cells.json")))
    om = load_om()
    lat2 = json.load(open(os.path.join(RAW, "lattice2.json")))
    need = collections.Counter(r for _, _, r in lat2 if r != "peninsula")
    have = collections.Counter(r for r, _ in om.values() if r != "peninsula")
    om_regs = {r for r in need if have[r] >= need[r]}   # regions fully covered by ERA5 points
    items = []
    for lon, lat, reg, a in eobs:
        if reg != "peninsula" and reg in om_regs: continue   # islands: use ERA5 points (finer, consistent)
        items.append([lon, lat, REG[reg] + " (E-OBS)", sig(a["tmaxJul"]), sig(a["tminJan"]), round(a["precipYear"]),
                      None, sig(a["hotDays"]), sig(a["frostDays"])])
    sun = []
    for (lon, lat), (reg, a) in sorted(om.items()):
        if reg != "peninsula":
            items.append([lon, lat, REG[reg] + " (ERA5)", sig(a["tmaxJul"]), sig(a["tminJan"]), round(a["precipYear"]),
                          round(a["sunHours"]), sig(a["hotDays"]), sig(a["frostDays"])])
        sun.append([lon, lat, REG[reg], round(a["sunHours"])])
    for lon, lat, reg, a in json.load(open(os.path.join(RAW, "power_points.json"))):
        items.append([lon, lat, REG[reg] + " (NASA POWER)", sig(a["tmaxJul"]), sig(a["tminJan"]), round(a["precipYear"]),
                      None, sig(a["hotDays"]), sig(a["frostDays"])])
    cov = collections.Counter(i[2] for i in items)
    notes.append(f"climateGrid: {len(items)} puntos. Península (+ islas sin datos ERA5): celdas E-OBS v31.0e 0,25° "
                 "(interpolación de estaciones ECA&D/AEMET) que tocan territorio español (≥0,5% de la celda), "
                 "periodo 2015-01-01..2024-12-31; si el centro cae fuera de España se usa un punto interior. "
                 "Islas: E-OBS casi no tiene celdas de tierra (5 en Baleares, 5 en Canarias). Baleares = 10 puntos Open-Meteo "
                 "ERA5/ERA5-Land (malla 0,25°, mismo periodo) en lugar de E-OBS. Canarias = 5 celdas E-OBS + 10 puntos ERA5 "
                 "(malla 0,2°; los otros 5 puntos previstos no se pudieron bajar: cuota diaria agotada). Ceuta y Melilla: "
                 "NASA POWER (MERRA-2, ~0,5°, celda muy marina: mínimas algo altas), mismo periodo.")
    notes.append("Plan original (Open-Meteo para toda la malla 0,25°, ~946 puntos) inviable: 10 años x 4 variables cuestan "
                 "~60-70 'API calls' por punto y el límite gratuito es 5.000/hora y 10.000/día; se agotó la cuota horaria tras ~70 puntos. "
                 "Comprobación en esos 70 puntos (Andalucía): ERA5 - E-OBS = tmaxJul -0,4 °C, tminJan -0,2 °C, precip +58 mm, "
                 "hotDays +1,5, frostDays +6 → fuentes compatibles.")
    notes.append("hotDays/frostDays/precipYear se normalizan a 365,25 días con los días válidos; tmaxJul/tminJan = media de todos los julios/eneros 2015-2024.")
    notes.append("sunHours: E-OBS no tiene insolación. En climateGrid solo está en puntos ERA5 (islas; null en el resto). "
                 "Capa aparte 'sunGrid' con todos los puntos Open-Meteo obtenidos: solo 70 en el sur de Andalucía (0,25°) + Baleares + Canarias; "
                 "la malla de 1° prevista para toda la península NO se pudo bajar (cuota diaria agotada; relanzar mañana "
                 "con LATTICE=lattice2.json fetch_climate.py y re-ejecutar assemble.py). NO sirve para una lente nacional. sunshine_duration del modelo (radiación directa >120 W/m²) sobreestima ~25-30% "
                 "frente a heliógrafos AEMET: úsese para comparar zonas, no como cifra oficial.")

    qb = json.load(open(os.path.join(RAW, "quakes_built.json")))
    s = qb["stats"]
    notes.append(f"quakes: {s['usgs']} eventos USGS + {s['emsc_added']} añadidos de EMSC (USGS casi no lista M3-4 "
                 f"en Iberia desde ~2010; {s['emsc_dupes']} duplicados descartados: <90 s y <0,6°). Filtro: M≥3,0, "
                 "1980-hoy, a ≤0,5° del territorio español (incluye mar de Alborán y algo del norte de Marruecos "
                 "junto a Melilla). Catálogo IGN no tiene API sencilla (formulario Liferay): no usado directamente, "
                 "aunque EMSC incorpora sus localizaciones.")

    fires = []
    for f in sorted(glob.glob(os.path.join(RAW, "effis_*.json"))):
        for e in json.load(open(f)):
            try: ha = float(e["ha"])
            except Exception: continue
            yr = int(str(e["date"])[:4]) if e.get("date") else None
            nm = f"{e.get('commune') or '?'} ({e.get('prov') or '?'})"
            fires.append([e["lon"], e["lat"], nm, round(ha), yr])
    fires.sort(key=lambda x: -x[3])
    fy = collections.Counter(x[4] for x in fires)
    fha = collections.defaultdict(float)
    for x in fires: fha[x[4]] += x[3]
    notes.append("fires: EFFIS (Copernicus EMS) áreas quemadas cartografiadas por satélite (MODIS/VIIRS/Sentinel-2), "
                 "WFS capas modis.ba.poly.2016..2025, COUNTRY=ES; centroide interior del polígono. El WFS no ofrece "
                 "años anteriores a 2016. EFFIS solo cartografía incendios de cierto tamaño (~≥30 ha; más pequeños en años recientes), "
                 "así que no es la estadística oficial EGIF del MITECO. 2025 puede estar incompleto/provisional.")
    notes.append("fires por año (n / ha): " + ", ".join(f"{y}: {fy[y]} / {round(fha[y]):,}".replace(",", ".") for y in sorted(fy)))

    out = {
        "name": "climate",
        "sources": [
            {"id": "openmeteo_era5", "name": "Open-Meteo Historical Weather API (ERA5 / ERA5-Land)", "publisher": "Open-Meteo / Copernicus C3S (ECMWF)",
             "url": "https://open-meteo.com/en/docs/historical-weather-api", "license": "CC BY 4.0", "year": 2024,
             "note": "Medias diarias reanálisis; periodo en notes", "curated": False},
            {"id": "eobs", "name": "E-OBS v31.0e gridded daily (0.25°, ensemble mean)", "publisher": "ECA&D / KNMI / Copernicus C3S",
             "url": "https://surfobs.climate.copernicus.eu/dataaccess/access_eobs.php", "license": "E-OBS: uso no comercial con atribución (ECA&D / UERRA / C3S)",
             "year": 2024, "note": "tx, tn, rr diarios 2015-2024", "curated": False},
            {"id": "nasa_power", "name": "NASA POWER daily point API (MERRA-2)", "publisher": "NASA LaRC",
             "url": "https://power.larc.nasa.gov/", "license": "Public domain (NASA)", "year": 2024,
             "note": "Solo Ceuta y Melilla, 2015-2024", "curated": False},
            {"id": "usgs_fdsn", "name": "USGS ComCat earthquake catalog (FDSN event)", "publisher": "U.S. Geological Survey",
             "url": "https://earthquake.usgs.gov/fdsnws/event/1/", "license": "Public domain", "year": 2026, "note": "M>=3, 1980-2026", "curated": False},
            {"id": "emsc_fdsn", "name": "EMSC-CSEM earthquake catalogue (FDSN event)", "publisher": "European-Mediterranean Seismological Centre",
             "url": "https://www.seismicportal.eu/fdsnws/event/1/", "license": "CC BY 4.0", "year": 2026,
             "note": "Complementa USGS; incluye localizaciones del IGN", "curated": False},
            {"id": "effis_ba", "name": "EFFIS burnt areas (Copernicus Emergency Management Service)", "publisher": "JRC / Comisión Europea",
             "url": "https://effis.jrc.ec.europa.eu/applications/data-and-services", "license": "Copernicus EMS / EFFIS data policy (uso libre con atribución)",
             "year": 2025, "note": "2016-2025", "curated": False},
            {"id": "naturalearth", "name": "Natural Earth 10m Admin 0 countries", "publisher": "Natural Earth",
             "url": "https://www.naturalearthdata.com/", "license": "Public domain", "year": 2024, "note": "Máscara de tierra", "curated": False},
        ],
        "fields": {
            "tmaxJul": {"label": "Máxima media de julio", "unit": "°C", "level": "point", "layer": "climateGrid", "source": "eobs", "source_islands": "openmeteo_era5 (Baleares, parte de Canarias), nasa_power (Ceuta, Melilla)",
                        "year": 2024, "desc": "Media de las temperaturas máximas diarias de julio (a 2 m)"},
            "tminJan": {"label": "Mínima media de enero", "unit": "°C", "level": "point", "layer": "climateGrid", "source": "eobs", "source_islands": "openmeteo_era5 (Baleares, parte de Canarias), nasa_power (Ceuta, Melilla)",
                        "year": 2024, "desc": "Media de las temperaturas mínimas diarias de enero (a 2 m)"},
            "precipYear": {"label": "Precipitación anual", "unit": "mm/año", "level": "point", "layer": "climateGrid", "source": "eobs", "source_islands": "openmeteo_era5 (Baleares, parte de Canarias), nasa_power (Ceuta, Melilla)",
                           "year": 2024, "desc": "Lluvia (y nieve equivalente) media anual"},
            "sunHours": {"label": "Horas de sol (modelo)", "unit": "h/año", "level": "point", "layer": "climateGrid", "source": "openmeteo_era5",
                         "year": 2024, "desc": "Duración de insolación anual según modelo (sobreestima frente a heliógrafo)"},
            "hotDays": {"label": "Días de chicharra", "unit": "días/año", "level": "point", "layer": "climateGrid", "source": "eobs", "source_islands": "openmeteo_era5 (Baleares, parte de Canarias), nasa_power (Ceuta, Melilla)",
                        "year": 2024, "desc": "Días al año con máxima ≥ 35 °C"},
            "frostDays": {"label": "Días de helada", "unit": "días/año", "level": "point", "layer": "climateGrid", "source": "eobs", "source_islands": "openmeteo_era5 (Baleares, parte de Canarias), nasa_power (Ceuta, Melilla)",
                          "year": 2024, "desc": "Días al año con mínima < 0 °C (¡abrígate!)"},
        },
        "muni": {}, "prov": {}, "ccaa": {},
        "points": {
            "climateGrid": {"label": "Malla climática", "source": "eobs+openmeteo_era5+nasa_power",
                            "fields": ["name", "tmaxJul", "tminJan", "precipYear", "sunHours", "hotDays", "frostDays"], "items": items},
            "sunGrid": {"label": "Horas de sol (malla gruesa)", "source": "openmeteo_era5",
                        "fields": ["name", "sunHours"], "items": sun},
            "quakes": {"label": "Terremotos M≥3 (1980-2026)", "source": "usgs_fdsn+emsc_fdsn",
                       "fields": ["name", "mag", "year", "depth"], "items": qb["items"]},
        },
        "notes": notes,
    }
    if fires:
        out["points"]["fires"] = {"label": "Incendios forestales cartografiados (2016-2025)", "source": "effis_ba",
                                  "fields": ["name", "ha", "year"], "items": fires}
    json.dump(out, open(os.path.join(OUT, "climate.json"), "w"), ensure_ascii=False, separators=(",", ":"))

    def rng(idx):
        v = [i[idx] for i in items if i[idx] is not None]
        return (min(v), max(v)) if v else (None, None)
    names = ["tmaxJul", "tminJan", "precipYear", "sunHours", "hotDays", "frostDays"]
    md = ["# climate — clima y catástrofes naturales", "",
          "Agente `climate`. Salida: `work/out/climate.json` (solo capas de puntos; sin datos muni/prov/ccaa).", "",
          "## Capas", "",
          f"- **climateGrid**: {len(items)} puntos (" + ", ".join(f"{k} {v}" for k, v in sorted(cov.items())) + ")",
          "  - campos: " + ", ".join(f"`{n}` [{rng(3+i)[0]}…{rng(3+i)[1]}]" for i, n in enumerate(names)),
          f"- **sunGrid**: {len(sun)} puntos con sunHours [{min(x[3] for x in sun)}…{max(x[3] for x in sun)}] h/año",
          f"- **quakes**: {len(qb['items'])} terremotos M≥3 (M≥5: {s['m5']}, máx M{s['maxmag']}); campos name, mag, year, depth (km)",
          f"- **fires**: {len(fires)} áreas quemadas EFFIS 2016-2025; campos name (municipio (provincia)), ha, year", "",
          "## Notas / fallos", ""] + [f"- {n}" for n in notes] + [
          "- NASA FIRMS no usado (requiere clave). Embalses: no es tarea de este agente.", ""]
    open(os.path.join(OUT, "climate.md"), "w").write("\n".join(md))
    print("\n".join(md))

if __name__ == "__main__":
    main()
