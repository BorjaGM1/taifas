# TAIFAS — España en hexágonos (contrato del proyecto)

A 4X-strategy-style hex map of Spain filled with **real public data**, translated into game
language, with a **half-meme** Spanish tone (humor in names, flavor text and advisors; the numbers
are always real and sourced). Inspired by a US version someone built from 31 public sources.
Everything user-facing is in **Spanish (Spain)**.

## Ground rules (all agents)

- ROOT = the folder containing this file's parent (`.../scratch-2026-11-26-a9e163`). Pipeline lives
  in `ROOT/work`, the website in `ROOT/site`.
- Python: `ROOT/work/.venv/bin/python -I` (numpy, shapely 2, pyproj, requests, pillow installed;
  add packages with `uv pip install --python ROOT/work/.venv/bin/python <pkg>`). Node 26 is also there.
- Downloads are untrusted data: put them in `work/raw/<agent>/` (one dir per agent), scripts in
  `work/scripts/<agent>/`, never run code from `raw/`. Always send a User-Agent
  `taifas-hexmap/0.1 (educational project)`; be gentle with rate limits (sleep between calls, retry
  with backoff). Cache downloads so re-runs don't re-download.
- **Never invent numbers.** If a source fails, try an alternative; if all fail, leave the field out
  and say so in `notes`. Curated lists (e.g. fiestas) are allowed only if each item is a well-known
  fact and the list is labeled `curated` in its source entry.
- Only touch your own files. Data agents write only `work/raw/<agent>/`, `work/scripts/<agent>/`,
  `work/out/<agent>.json` and `work/out/<agent>.md`.
- Codes: municipality = INE 5-digit string `"PPMMM"` (e.g. Madrid `"28079"`); province = 2-digit
  string `"01".."52"`; CCAA = INE 2-digit string `"01".."19"` (01 Andalucía … 13 Madrid … 18 Ceuta,
  19 Melilla). Always zero-padded strings.
- Coverage: peninsula + Baleares + Canarias + Ceuta + Melilla. Andorra/Gibraltar/Portugal are not
  in the grid.

## Per-source output: `work/out/<agent>.json`

```json
{
  "name": "socio",
  "sources": [{"id":"ine_padron","name":"Padrón continuo 2024","publisher":"INE",
               "url":"https://...","license":"CC BY 4.0","year":2024,"note":"", "curated": false}],
  "fields": {"pop": {"label":"Población","unit":"hab","level":"muni","source":"ine_padron",
                     "year":2024,"desc":"Habitantes empadronados"}},
  "muni": {"28079": {"pop": 3416771}},
  "prov": {"28": {"unemp": 9.8}},
  "ccaa": {"13": {"rd_pct_gdp": 1.8}},
  "points": {"bars": {"label":"Bares","source":"osm","fields":["name"],
                      "items": [[-3.70, 40.41, "Bar Pepe"], ...]}},
  "notes": ["Dato X no disponible por Y"]
}
```
Each `point` item is `[lon, lat, name, ...extra values in the order of "fields" after name]`.
Keep numbers rounded sensibly (≤4 significant decimals). Also write `work/out/<agent>.md`: a short
human report (fields, coverage counts, what failed).

## Geo module (owned by agent `geo`)

`work/scripts/geo/geo.py` importable by others (`sys.path.insert`), exposing:
- `project(lon, lat) -> (x, y)` in metres, EPSG:3035 (LAEA Europe), y north-up, **with the
  Canarias inset translation applied** to points in Canarias (lat < 30).
- `lonlat_to_hex(lon, lat) -> hex_id | None` (None if not on a land hex).
- `load_grid()` -> the grid dict.
Grid files: `work/out/grid.json` (hexes), `work/out/munis.json` (muni metadata), 
`work/out/muni_hex_weights.json` (`{"28079": [[hex_id, weight], ...]}`, weights sum to 1).

Hex grid: pointy-top, flat-to-flat distance 10 km (circumradius R = 5773.5 m), axial (q, r) with
`x = x0 + R*sqrt(3)*(q + r/2)`, `y = y0 + 1.5*R*r`. A hex is land if ≥ 40% of its sample points
fall in a Spanish municipality (keep tiny islands/Ceuta/Melilla with ≥1 hex anyway). Canarias is
gridded in place and then shifted by an integer lattice offset into an inset box SW of the
peninsula (the classic "Canarias en su cajita").

## Website data: `site/data/*.json` (written by `join`, consumed by the frontend)

All coordinates are projected metres (post-inset), y north-up (the frontend flips for canvas).

- `hexes.json`
  ```json
  {"hexR":5773.5,"orient":"pointy","bbox":[minx,miny,maxx,maxy],
   "insets":[{"id":"canarias","label":"Canarias (en su cajita)","box":[x0,y0,x1,y1]}],
   "n": 5900,
   "enums":{"terrain":["llanura","colinas","montaña","alta montaña"],
            "cover":["cultivo","olivar y viñedo","dehesa","pradera","bosque","matorral","desierto",
                     "urbano","humedal","nieve y roca"],
            "resource":["vino","aceite","jamón","pesca","naranjas","eólica","solar","nuclear",
                        "mina","puerto","aeropuerto","castillo","..."]},
   "cols":{"id":[...],"x":[...],"y":[...],"muni":["28079",...],"muniName":[...],"prov":[...],
           "ccaa":[...],"terrain":[0..3],"cover":[0..9],"elev":[m],"coast":[0|1],"river":[0|1],
           "city":["28079"|null],"wonder":["w_alhambra"|null],"resource":[idx|null],
           "food":[int],"prod":[int],"gold":[int],"sci":[int],"cult":[int],"faith":[int],
           "tour":[int],"joy":[int],
           "<lensField>":[number|null], ...}}
  ```
  Yields are small integers 0–12 like a strategy game (game names: Comida, Producción, Oro,
  Ciencia, Cultura, Fe, Turismo, Alegría). Any lens field referenced by `lenses.json` exists in
  `cols`.
- `geo.json`: `{"neighbors":[{"name":"Portugal","label":"Aquí hay dragones","rings":[[[x,y],...]]}],
  "rivers":[{"name":"Ebro","lines":[[[x,y],...]]}],
  "seaLabels":[{"text":"Mar Mediterráneo","x":..,"y":..}], "provLabels":[{"prov":"28","name":"Madrid","x":..,"y":..}]}`
- `cities.json`: array of
  `{"id":"28079","name":"Madrid","prov":"28","provName":"Madrid","ccaa":"13","ccaaName":"Comunidad de Madrid",
    "hex":123,"x":..,"y":..,"pop":3416771,"tier":1,"capital":"estado|ccaa|prov|null",
    "epithet":"Capital del Reino y de los atascos",
    "districts":[{"key":"campus","label":"Campus","icon":"🎓","reason":"27 universidades (OSM)"}],
    "citizens":[{"label":"Información y comunicaciones","share":0.071,"natShare":0.032,"lq":2.2}],
    "citizensNote":"Empresas por actividad (INE DIRCE 2024)",
    "yields":{"food":..,"prod":..,"gold":..,"sci":..,"cult":..,"faith":..,"tour":..,"joy":..},
    "stats":{"income":..,"age65":..,"foreign":..,"unemp":..,"bars":..,"churches":..},
    "wonders":["w_..."],"fun":["1 de cada 4 ..."]}`
  Cities = municipalities ≥ 20 000 inhabitants + every province capital + Ceuta + Melilla.
  tier: 1 = ≥ 500k, 2 = ≥ 100k, 3 = ≥ 50k, 4 = rest.
- `wonders.json`: `[{"id":"w_alhambra","name":"Alhambra","kind":"cultural|natural|moderna|meme",
  "hex":..,"x":..,"y":..,"city":"18087"|null,"rule":"Patrimonio Mundial UNESCO + 2,7 M visitantes",
  "stat":"2,7 M visitantes (2023)","source":"..."}]`
- `lenses.json`: `[{"key":"siesta","label":"Índice Siesta","group":"serio|meme","field":"tmaxJul",
  "scale":"seq|div|log|cat","palette":"heat","unit":"°C","desc":"...","source":"Open-Meteo ERA5"}]`
  (aim for ~20 lenses, at least 8 meme ones). `group:"base"` = the default terrain view.
- `advisors.json`: `[{"key":"cunado","name":"El Cuñado","role":"Asesor de todo","avatar":"🧔",
  "quote":"...","items":[{"text":"...","hex":123|null,"city":"28079"|null}]}]` — 9 advisors.
- `explorer_munis.json` / `explorer_provs.json`:
  `{"fields":{"pop":{"label":"Población","unit":"hab","desc":"...","source":"..."}},
    "cols":{"code":[...],"name":[...],"prov":[...],"pop":[...], ...}}` — one entry per municipality
  (≈8 131) / province (52). For munis, `hex` col = hex id holding most of it (for map linking).
- `meta.json`: `{"title","subtitle","built","sources":[{name,publisher,url,license,year}],
  "disclaimers":[...],"jokes":[...],"counts":{...}}`

## Tone guide (memes)

Spanish-from-Spain internet humor, affectionate, never mean or political: siesta, guiris, tapas y
bares, el cuñado que lo sabe todo, la abuela ("¡abrígate!"), España vaciada, rotondas, molinos de
Don Quijote, Mercadona, "Canarias en su cajita", "Sí, Teruel existe", Portugal as "Aquí hay
dragones", fiestas. No real living people, no political parties, no regional insults, no
impersonating brands (mentioning them as data is fine). The 4X look is generic: do not use any
existing game's name, logo, art, icons or UI.
