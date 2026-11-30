# The data pipeline (`work/`)

Python scripts that turn public sources into the nine JSON files of the website. One folder per topic in `scripts/`;
`run.py` runs them in order. This file documents how to rebuild the data and the format of what comes out.

## Rebuilding the data

Nothing here has to be run to work on the website: `site/data/*.json` and `work/out/` are in git.

```
make data          # from the repository root: creates .venv from requirements.txt and runs work/run.py
make data-check    # the same, and fails if any published figure changed (git diff on work/out and site/data)
make data-list     # the steps, in order
```

`work/run.py` is the pipeline: its `STEPS` list is the order, and `python work/run.py --help` shows how to run one
topic or continue from one. Without `make`: install `requirements.txt` in any Python 3.12+ and run `python work/run.py`.

- **Cache.** Every step keeps what it downloads in `work/raw/<topic>/` (about 2.4 GB, not in git) and answers from
  there when the file exists. To refresh a source, delete its cached file and run again;
  `python work/scripts/fetch_inputs.py --check` compares 25 fixed-URL inputs with their live versions without writing.
- **Two downloads are in git** because not everyone can repeat them: the Open-Meteo answers
  (`raw/climate/om_batches/`, `lattice2.json`; the free archive has a daily quota that the full lattice does not fit
  in, so the published data uses the 90 points that arrived) and the AEMET sunshine normals
  (`raw/climate/aemet_sun.json`; AEMET needs a personal key). Their steps only run with
  `python work/run.py --refresh openmeteo` or `--refresh aemet` (key in `.env`, see `.env.example`).
- **Years.** The choices a refresh has to revisit are in `scripts/vintage.py` (which year of GDP, DIRCE, tourism and
  SEPE; the sun pattern; the INE tables). The texts of the site take every year from the data. The climate window
  (2015-2024), the fire years (2016-2025) and the curated lists of `culture/build.py` are written in their scripts.
- **A rebuild with no new data changes no file**: `built` in `meta.json` is kept, and the `retrieved` dates of
  `meta.sources` come from the dates of the cached downloads.

Things a rerun will not tell you:

- **Moving sources.** Natural Earth comes from the `master` branch, not a tag. INE, SEPE and EMSC serve the latest data
  at the same URL, and Wikidata and OpenStreetMap change every day: a refresh changes counts.
- **Wikidata is slow and unordered.** The two big BIC queries of `culture/build.py` can answer 502/504 or 429; the
  cache keeps what already arrived, so wait a few minutes and run again. Rows come in no fixed order: a fresh
  `unescoParts` list has the same items in another order.
- **`culture/fetch_wd.py`** is the first exploration and is not a step: nothing reads what it writes.
- **Overpass fails by layers.** `osm/fetch.py` stops the run when a layer does not arrive; the ones that did are
  cached, so running `python work/run.py --from osm` again only asks for what is missing.
- The join asks every `meta.sources` url (`--no-url-check` skips it) and stops if a published id of
  `out/ids.lock.json` disappears or moves. It prints `ERRORS: none` and exits with 0 when every check passes; any
  error exits with 1 (the files are already written: do not publish them as they are).

Checked on 30-Nov-2026:

- **Same downloads, new computation.** `make data-check` on the cached `work/raw`: about three minutes, and `git diff`
  empty on `work/out` and `site/data` (the data were built with Python 3.13; this ran on 3.12).
- **Clean clone, everything downloaded again.** `make build` and `make qa` pass, and `make data` gets to the end with
  what Wikidata and OpenStreetMap had changed in four days and nothing else: same 5,893 hexes, 432 cities and 88
  wonders with their ids; 49 of the 64 hex columns byte-identical and the other 15 different in at most 57 hexes;
  42,457 bars instead of 42,441, 38,945 churches instead of 38,934, four more earthquakes, five more AVE trips.
  Getting there took three fixes that are now in the code: the OpenStreetMap step went on with three layers missing
  (it now stops and says which, and a second run only asks for those), `culture/build.py` looked one place up by name
  in Wikidata and got no answer (every place now carries its id), and two source documents of the hand-made lists had
  no downloader (they are in `fetch_inputs.py`).
- **OpenStreetMap is the slow part:** the public Overpass servers took 3 h 14 min for the 23 layers, most of them in
  twelve pieces, and three layers did not arrive at the first try.

## Conventions

- Codes are always zero-padded strings: municipality = INE 5 digits `"PPMMM"` (Madrid `"28079"`); province = 2 digits
  `"01".."52"`; region (CCAA) = INE 2 digits `"01".."19"` (01 Andalucía … 13 Madrid … 18 Ceuta, 19 Melilla).
- Coverage: peninsula, Baleares, Canarias, Ceuta and Melilla. Andorra, Gibraltar and Portugal are not in the grid.
- **No invented numbers.** If a source fails the field is left out and a line in `notes` says so. Hand-made lists are
  allowed only when every item is a well-known fact, and their source entry carries `"curated": true`.
- Downloads are untrusted data: they go to `work/raw/<topic>/`, nothing there is ever executed, and every request
  sends the User-Agent `taifas-hexmap/0.1 (educational project)`, waits between calls and retries with backoff.
- One folder per topic: `scripts/<topic>/` writes `raw/<topic>/` (cache) and `out/<topic>.json` + `out/<topic>.md`.

## Per-source output: `work/out/<topic>.json`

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
Keep numbers rounded sensibly (≤4 significant decimals). Also write `work/out/<topic>.md`: a short
human report (fields, coverage counts, what failed).
Round 3 adds two such files: `work/out/censo.json` (`scripts/socio/censo.py`; fields `pop15`, `eduHigherN`, `eduHigher`,
`pop1664` per municipality and province, source `ine_censo`) and `work/out/ways.json` (`scripts/geo/ways.py`; keys
`roads`, `rail`, `ave` as in geo.json, plus `counts`, `checks` and the sources `ne_roads`, `ne_railroads`, `renfe_gtfs`).

## Geo module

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
           "<lensField>":[number|null], ...,
           "q":[int],"r":[int],"inset":[0|1]},
   "resourceRules":{"vino":"...", ...}}
  ```
  Yields are small integers 0–12 like a strategy game (game names: Comida, Producción, Oro,
  Ciencia, Cultura, Fe, Turismo, Alegría). **Yields are percentile grades, not quantities**: each one is
  `round(12·p^1.6)` of the percentile `p` of a weighted mix of component percentiles (recipes in
  `meta.howYieldsParts`), so a 6 is not "twice" a 3 and yields of different kinds do not add up. Any lens field
  referenced by `lenses.json` exists in `cols`; today: `pop dens income unemp gdpPc age65 foreign tertiary lifeExp
  precipYear tmaxJul tminJan hotDays frostDays sunHours quakes fireHa barsPer10k barChurch roundabouts100 mercadonaKm
  popChange guiri windTurbines castles churchesPer10k bars churches gini ageMean hhSingle youthVsOld military
  lidlVsMercKm motherAge popChange21 eduHigher unempRegPct`. `eduHigher` = % of the residents aged 15+ with higher
  education (Censo anual de población) and `unempRegPct` = SEPE registered unemployed per 100 residents aged 16-64: both
  ratios of the municipal counts spread by area, counting only the municipalities with a published figure (above and
  below the line); no provincial figure is ever spread as municipal. `q`, `r`: axial lattice coordinates from `work/out/grid.json` ((0, 0) = Puerta
  del Sol; Canarias already shifted into its box); `inset` 1 = a Canarias hex. `resourceRules` = `meta.resourceRules`.
  **Hex id = index in `cols` (and in grid.json), never renumbered**: an id always means the same (q, r); see "Frozen ids".
  `resourceRules` (and `meta.resourceRules`) are listed **in priority order**: a hex shows one resource, the first rule
  that matches (`nuclear`, `aeropuerto`, `puerto`, `vino`, `jamón`, `mina`, `eólica`, `solar`, `naranjas`, `aceite`,
  `pesca`, `castillo`); `meta.resourceCounts` counts that one resource per hex.
- `geo.json`: `{"neighbors":[{"name":"Portugal","label":"Aquí hay dragones","rings":[[[x,y],...]]}],
  "rivers":[{"name":"Ebro","lines":[[[x,y],...]]}],
  "seaLabels":[{"text":"Mar Mediterráneo","x":..,"y":..}], "provLabels":[{"prov":"28","name":"Madrid","x":..,"y":..}],
  "insets":[{"id","label","box"}], "frame":[x0,y0,x1,y1],
  "ccaaLabels":[{"ccaa":"13","name":"Comunidad de Madrid","short":"Madrid","x":..,"y":..,"hex":..}],
  "roads":[[12,13,57,...],...], "rail":[[...],...], "ave":[[...],...]}` (`frame` = the
  extent the neighbours are clipped to; `ccaaLabels` = the hex deepest inside each community).
  `roads`, `rail`, `ave` (round 3, `work/scripts/geo/ways.py` -> `work/out/ways.json`): the road network as **chains of
  hex ids**, each id a neighbour of the one before (at least two ids per chain). The hex paths of all the features of a
  layer are merged into one graph, small detours (a corner clipped, two lines one hex apart) are dropped and the graph is
  cut at its junctions, so two chains of a layer share no edge and a junction hex ends one chain and starts the next.
  `roads` = Natural Earth 1:10m roads of type Major Highway and Secondary Highway (autovías, autopistas, main national
  roads); `rail` = every Natural Earth 1:10m railroad; `ave` = the stations of the Renfe GTFS trains AVE, AVLO, AVE
  Euromed, AVANT and AVANT EXP, joined in a straight line between consecutive stations (the GTFS has no `shapes.txt`; an
  express hop that skips stations is dropped when the stopping chain is at most 60 % longer, trying the hops with the
  fewest trains first, so the real track, which carries every train, stays; a straight line that would cross the sea, as
  Camp de Tarragona-Castelló over the golfo de Sant Jordi, is replaced by the path with the fewest land hexes between the
  two stations, the one nearest the line). Canarias chains are in its
  box like every hex. A layer whose download fails is left out (the key does not exist): check before drawing.
- `cities.json`: array of
  `{"id":"28079","name":"Madrid","prov":"28","provName":"Madrid","ccaa":"13","ccaaName":"Comunidad de Madrid",
    "hex":123,"x":..,"y":..,"pop":3416771,"tier":1,"capital":"estado|ccaa|prov|null",
    "epithet":"Capital del Reino y de los atascos",
    "districts":[{"key":"campus","label":"Campus","icon":"🎓","reason":"27 universidades (OSM)","lq":2.1,"level":"muni"}],
    "citizens":[{"label":"Información y comunicaciones","share":0.071,"natShare":0.032,"lq":2.2}],
    "citizensNote":"Empresas por actividad (INE DIRCE 2024)",
    "yields":{"food":..,"prod":..,"gold":..,"sci":..,"cult":..,"faith":..,"tour":..,"joy":..},
    "stats":{"income":..,"age65":..,"foreign":..,"unemp":..,"bars":..,"churches":..},
    "wonders":["w_..."],"fun":["1 de cada 4 ..."]}`
  Cities = municipalities ≥ 20 000 inhabitants + every province capital + Ceuta + Melilla.
  tier: 1 = ≥ 500k, 2 = ≥ 100k, 3 = ≥ 50k, 4 = rest. City id = INE 5-digit code (stable).
  `districts[].lq` (optional) = location quotient shown as «×2,1»; `districts[].level` = `"muni"` when the city's own
  data proves the district, `"prov"` when it comes from a provincial figure (Zona Industrial from the provincial VAB,
  Huerta from provincial farm employment).
- `wonders.json`: `[{"id":"w_unesco_314","name":"Alhambra, Generalife y Albaicín de Granada","kind":"cultural|natural|moderna|meme",
  "hex":..,"x":..,"y":..,"city":"18087"|null,"rule":"Patrimonio Mundial UNESCO desde 1984",
  "stat":"Alhambra y Generalife: 2,7 M visitantes (2025)","source":"...","short":"Alhambra y Albaicín"}]`
  `stat` = the figure (visitors, capacity, flavour), `rule` = why it is a wonder (never empty; the UNESCO sites
  without a visitor figure carry the listing in `stat` and say only «Uno de los 50 de España» in `rule`, so that
  «stat · rule» never repeats itself). `short` = the map label, at most
  28 characters, written by hand from the official name (`WONDER_SHORT` in the join; equal to `name` when it fits).
  Ids: `w_unesco_<WHC id>`; `w_pn_*`, `w_top_*`, `w_estadio_*`, `w_meme_*` are frozen in the curated lists of
  `work/scripts/culture/build.py` (field `id` of the culture.json point layers), never their list position.
- `lenses.json`: `[{"key":"siesta","label":"Índice Siesta","group":"serio|meme","field":"tmaxJul",
  "scale":"seq|div|log|cat","palette":"heat","unit":"°C","desc":"...","source":"E-OBS v31.0e · ERA5 (2015-2024)",
  "center":0,"better":"up|down|null","level":"hex|muni|prov|ccaa","year":2025|"2015-2024"|null,
  "note":"..."|null,"icon":"😴"}]`
  (aim for ~20 lenses, at least 8 meme ones). Round 3 adds two municipal lenses next to their provincial / regional
  siblings, which stay as they were: `paroRegistrado` («Paro registrado», field `unempRegPct`, SEPE + Censo anual; not the
  EPA rate of `paro`) and `titulados` («Titulados superiores», field `eduHigher`, Censo anual, ages 15+; `estudios` stays
  the Eurostat 25-64 figure by community). `group:"base"` = the default terrain view. `center` (div scales, and
  `barIglesia` = 1 on its log scale) = the neutral middle; `better` = legend arrow (more is better / worse, null =
  no verdict). `level` = the finest geography the figure really has: `hex` (computed per hexagon: points, climate grid,
  elevation), `muni` (municipal figures spread over hexagons by area), `prov` / `ccaa` (one value painted on the whole
  province / community; the join checks this against the column). `year` = data year (number) or period
  (`"AAAA-AAAA"`), null only for `terreno` (no field). `note` = the caveat, apart from `desc` (null when there is
  none). `icon` = one emoji. Every `source` names its year.
- `advisors.json`: `[{"key":"cunado","name":"El Cuñado","role":"Asesor de todo","avatar":"🧔",
  "quote":"...","items":[{"text":"...","hex":123|null,"city":"28079"|null,"prov":"28"}]}]` — 9 advisors.
  `prov` (optional) = the province an item is about. Each Cuñado item also has `"x":"barsPer10k","y":"age65",
  "rho":0.77,"n":50`: the pair behind the sentence as `explorer_provs` keys, its Spearman ρ (2 decimals, as printed)
  and the number of provinces (Ceuta and Melilla are left out of the Cuñado's ρ, so the Explorer over 52 may differ
  a little).
- `explorer_munis.json` / `explorer_provs.json`:
  `{"fields":{"pop":{"label":"Población","unit":"hab","desc":"...","source":"..."}},
    "cols":{"code":[...],"name":[...],"prov":[...],"pop":[...], ...}}` — one entry per municipality
  (≈8 131) / province (52). For munis, `hex` col = hex id holding most of it (for map linking; a city's own hex).
  Besides `code`, `name`, `prov` (munis) / `ccaa` (provs) and `hex`, `cols` has one column per key of `fields`, and each
  field describes itself (`label`, `unit`, `desc`, `source` with its year), so the column names are data, not schema.
  Round 3 adds `eduHigher` and `unempRegPct` to both tables, under the names of the hexes.json columns (a lens finds its
  variable by its `field`): per municipality its own figure, per province the census figure of the province and its
  registered unemployment (sum of the published municipalities) per 100 residents aged 16-64.
- `meta.json`: `{"title","subtitle","built","sources":[...],"howYields":{...},"resourceRules":{...},
  "resourceCounts":{...},"disclaimers":[...],"jokes":[...],"droppedLenses":[...],"counts":{...},
  "method":{...},"howYieldsParts":{...}}`
  - `sources[]`: `{name, publisher, url, license, year, curated, id, nameEs, licenseEs, group, usedFor, retrieved,
    files, bytes, note}`. `id` = the topic's source id (`ine_epa`, `osm`...). `licenseEs` = the license in Spanish, to
    print instead of `license` (equal to it where it was already Spanish). `url` = a page a person can open (the agents
    keep the endpoint they downloaded from); `""` when there is no single page (`curated_visits`: each monument cites
    its own source in `wonders[].source`). `nameEs` = Spanish name. `group` = `territorio | gente | economia | clima |
    osm | curadas` (`curadas` = heritage, wonders and hand-made lists, Wikidata included; `curated` says whether the
    list itself is hand-made). `usedFor` = `{"lenses":[lens keys],"yields":[yield keys],"resources":[resource names],
    "also":[other places, Spanish text]}`, crossed from lenses.json, `howYieldsParts` and `resourceRules`.
    `retrieved` = date (`AAAA-MM-DD`) of the newest cached download in `work/raw`, `files` / `bytes` = that cache.
    `note` = the source's limit, in Spanish. The join asks every `url` (HEAD, then GET) and lists any 4xx/5xx in
    ERRORS, which makes it exit with code 1; a 429 (too many requests) is asked again after a pause and, if it
    persists, only logged, like no answer at all (`--no-url-check` skips it; the result goes to
    `work/raw/join/url_check.json`).
    Round 3 sources (appended at the end of the list): `ine_censo` (Censo anual de población: studies by municipality and
    population 16-64), `ne_roads`, `ne_railroads` (Natural Earth 1:10m) and `renfe_gtfs` (Renfe GTFS, CC BY 4.0); the
    three road sources feed `usedFor.also` («Caminos del mapa: …»).
  - `howYields` = one Spanish sentence per yield (+ `escala`); `howYieldsParts` = the same recipes as data:
    `{"food":[{"weight":0.5,"label":"...","source":"CORINE Land Cover 2018","sourceIds":["clc2018"]}, ...], ...}`
    (weights add up to 1 per yield; `sourceIds` are `sources[].id`).
  - `resourceRules` = rule text per resource; `resourceCounts` = hexes showing each resource (one per hex, first rule
    that matches); `droppedLenses` = lenses left out for lack of data; `counts` = headline counts (Spanish keys).
  - `method` = how the map is built, four blocks, each with numbers and a ready-to-print Spanish `text`:
    `grid` `{crs:"EPSG:3035", crsName, orient, hexKm:10, hexR, hexKm2, n, nCanarias, landShare:0.4, nForced,
    origin:{q:0,r:0,hex,label}, text}`; `cities` `{n, minPop:20000, nMinPop, nCapitalsBelow,
    tiers:[{tier,minPop,n}], text}`; `terrain` `{source, samples:61, thresholds:{colinas:{relief,mean},
    montaña:{relief,mean}, "alta montaña":{max,mean}}, classes:[{key,n,rule}], text}`; `cover` `{source, rule,
    classes:[{key,n,clc:[CORINE codes]}], text}`. Thresholds and the CORINE grouping are those of
    `work/scripts/geo/s5_write.py`; the counts are read from grid.json.

## Frozen ids (`work/out/ids.lock.json`)

The game and the trailer rely on stable ids: hex = id of hexes.json, city = INE 5-digit code, province = 2 digits,
wonder = `w_*` id. The join writes `work/out/ids.lock.json` (`hex[i] = [q, r]` of hex id i; `wonders` and `cities`:
id -> hex id) and **stops before writing anything** if a published id disappears or moves (a hex whose (q, r)
changes, a wonder or city that vanishes or changes hex). New ids are appended by a build into `site/data`; a build with
`--out DIR` checks but does not touch the lock. To accept a deliberate change, edit the lock by hand.
A new curated wonder gets a new id in its list in `work/scripts/culture/build.py` (`TOP`, `LIGA`, `MEME`, `OAPN`);
never renumber the others.
