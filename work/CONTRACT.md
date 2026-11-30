# TAIFAS — España en hexágonos (contrato del proyecto)

A 4X-strategy-style hex map of Spain filled with **real public data**, translated into game
language, with a **half-meme** Spanish tone (humor in names, flavor text and advisors; the numbers
are always real and sourced). Inspired by a US version someone built from 31 public sources.
Everything user-facing is in **Spanish (Spain)**.

## Ground rules (all agents)

- ROOT = the folder that holds `work/` and `site/` (the repository root; every script finds it from its own
  path, none has it written in). Pipeline lives in `ROOT/work`, the website in `ROOT/site`.
- Python: `ROOT/work/.venv/bin/python -I` with the packages of `work/requirements.txt` (numpy, shapely 2, pyproj,
  requests, pillow, h5py; add one with `uv pip install --python ROOT/work/.venv/bin/python <pkg>` and list it there).
  Node 26 is also there.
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
Round 3 adds two such files: `work/out/censo.json` (`scripts/socio/censo.py`; fields `pop15`, `eduHigherN`, `eduHigher`,
`pop1664` per municipality and province, source `ine_censo`) and `work/out/ways.json` (`scripts/geo/ways.py`; keys
`roads`, `rail`, `ave` as in geo.json, plus `counts`, `checks` and the sources `ne_roads`, `ne_railroads`, `renfe_gtfs`).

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
    files, bytes, note}`. `id` = the agent's source id (`ine_epa`, `osm`...). `licenseEs` = the license in Spanish, to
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

## Rebuilding the data

`site/data/*.json` and `work/out/` are in git; `work/raw/` (the downloads, about 2.4 GB) is not. Nothing here has to be
run to work on the website. Every script caches what it downloads in `work/raw/<topic>/` and answers from the cache when
it exists: **to refresh a source, delete its cached file and run the step again.** All commands run from `work/`.

Setup: `uv venv .venv && uv pip install --python .venv/bin/python -r requirements.txt`. AEMET needs a key of your own
in `ROOT/.env` (`AEMET_API_KEY=...`, not in git); nothing else needs an account.

**0. Inputs with no fetcher of their own.** `.venv/bin/python -I scripts/fetch_inputs.py` downloads the 26 files that the
first build fetched by hand (es-atlas boundaries, Natural Earth, INE tables, SEPE, Eurostat, EMSC, E-OBS, one Wikipedia
page); the list with every URL is in that file. It never overwrites: `--refresh socio/t29005.csv` replaces one file,
`--check` compares the live files with `work/raw` without writing. Run it before anything else.

| # | topic | commands, in order | writes |
|---|---|---|---|
| 1 | geo | `scripts/geo/s1_grid.py`, `s2_elev.py`, `s3_clc.py`, `s4_layers.py`, `s5_write.py` (`s6_preview.py` draws a check image); then `scripts/geo/ways.py` (`--preview PNG`) | `out/grid.json`, `munis.json`, `muni_hex_weights.json`, `geo_layers.json`, `ways.json` |
| 2 | socio | `scripts/socio/dl.py`, `scripts/socio/build.py`; `scripts/socio/censo.py` | `out/socio.json`, `out/censo.json` |
| 3 | economy | `scripts/economy/probe.py raw/economy scripts/economy` (fetches the four Eurostat regional files), `scripts/economy/build.py .` | `out/economy.json` |
| 4 | osm | `scripts/osm/fetch.py` (Overpass, slow; layer names as arguments to fetch only some), `scripts/osm/build.py` | `out/osm.json` |
| 5 | climate | `lattice.py`, `fetch_climate.py 2015-01-01 2024-12-31 10`, `lattice2.py`, `LATTICE=lattice2.json` + the same `fetch_climate.py` line, `eobs_grid.py`, `fetch_power.py`, `fetch_quakes.py`, `build_quakes.py`, `fetch_fires.py`, `assemble.py`; then the sun lens: `fetch_aemet_sun.py`, `fetch_power_sun.py`, `calibrate_sun.py --pattern power` (all in `scripts/climate/`) | `out/climate.json`, `out/sun.json` |
| 6 | culture | `scripts/culture/build.py` (needs `out/munis.json` from geo; asks Wikidata for whatever is not cached) | `out/culture.json` |
| 7 | join | `scripts/join/build_site_data.py` (options: `--out DIR` for a test copy, `--no-url-check`), then from ROOT `python3 -I work/scripts/join/patch_site_data.py site/data` (thousands dot in 4-digit counts), then `python3 -I site/build.py --preview` | `site/data/*.json`, `site/dist/` |

Topics 2 to 6 do not depend on each other; socio, economy and culture read geo's `out/munis.json` or its module, so geo goes first. The join prints `ERRORS: none` and exits with 0 when every check
passes; any error exits with 1 (the files are already written: do not publish them as they are). Regenerating without new
source data must not change any existing key or value: compare with the JSON of git HEAD (only `built` changes; the
`retrieved` dates of `meta.sources` and the OpenStreetMap query date come from the dates of the cached downloads).

Things a rerun will not tell you:

- **Sun lens.** `calibrate_sun.py` without `--pattern power` picks the Open-Meteo pattern when `raw/climate/sun_om.json`
  exists; the published `out/sun.json` was made with `power`.
- **Open-Meteo quota.** The first `fetch_climate.py` run was cut by the free daily quota, which is why `lattice2.py` (a
  smaller lattice) and E-OBS/NASA POWER exist. A fresh fetch may get more or fewer points than the cached
  `raw/climate/om_batches/`, and the climate fields move with it.
- **Years written by hand.** A new vintage needs these looked at: `SEPE_YEAR` in `scripts/fetch_inputs.py` and the
  `paro_<year>.csv` name in `economy/build.py`; the years in `economy/build.py`; the period in `climate/fetch_fires.py`,
  `fetch_quakes.py` and `eobs_grid.py` (and the E-OBS file name, which carries version and period); the texts
  "2001-2025" and the 2021 baseline of the «boom» lens in `join/build_site_data.py`; the curated figures (visitors,
  stadiums, wine regions) in `culture/build.py`.
- **Moving sources.** Natural Earth comes from the `master` branch, not a tag. INE, SEPE and EMSC serve the latest data
  at the same URL, and Wikidata and OpenStreetMap change every day: a refresh changes counts.
- **Wikidata lists in `culture/fetch_wd.py`** are the first exploration; nothing reads its `bic_direct`, `bic_up` or
  `do_wine`. The queries the build uses are in `culture/build.py`, `culture/resolve.py` and the join.

- **Wikidata is slow and unordered.** The two big BIC queries of `culture/build.py` can answer 502/504 or 429; the
  cache keeps what already arrived, so wait a few minutes and run the build again. Rows come in no fixed order: a
  fresh `unescoParts` list has the same items in another order.

- **`socio/dl.py` fetches more than it needs.** It downloads the 167 ADRH tables of three indicators (about 2 GB;
  the first build was stopped at 106 of them); `socio/build.py` reads ten.

Checked on 30-Nov-2026, in copies outside the repository:

- **Downloads.** `fetch_inputs.py --check` found 24 of the 26 files byte-identical to `work/raw` (the two EMSC lists
  had new earthquakes).
- **Computation.** With `work/raw` as it is and an empty `work/out`, every step of the table ran (except
  `fetch_climate.py`, which would spend the Open-Meteo quota) in about six minutes, and the 13 JSON of `work/out` and
  the 9 of `site/data` came out byte-identical to git, apart from `built` in `meta.json`.
- **From an empty cache.** Only `eobs_grid.py` (identical) and `culture/build.py` (same output except what Wikidata
  changed in four days: BIC counts in 12 municipalities, three coordinates, one UNESCO component id).

Not checked: downloading geo, socio, economy, osm and climate again from nothing.

## Link parameters (`#hash`, read by `applyHash` in `site/src/app.js`)

Never rename or remove one; only add.

| param | value | meaning |
|---|---|---|
| `l=` | lens key | active lens (`l=bares`) |
| `c=` | INE 5-digit code | open city sheet (`c=28079`); excludes `p=` |
| `p=` | province code (2 digits) | open province sheet (`p=44`), only when no city is open |
| `a=` | advisor key | open advisor panel (`a=cunado`) |
| `e=` | `1` | Explorer open |
| `v=` | `x,y,hexPx` | view centre and zoom. **`v=` is in the data's coordinates** (hexes.json metres, Canarias in its original box), whatever the screen does with the inset (in portrait phones the box moves under Andalucía and `v=` is translated back). Left out while the map has not been moved: whoever opens the link gets Spain fitted to their screen |
| `al=` | section | open Almanaque section (`como`, `rendimientos`, `terreno`, `lentes`, `recursos`, `maravillas`, `fuentes`, `avisos`), written and read by the share lane through `A.almanacSection()` / `A.openAlmanac()` |
| `vw=`, `vh=` | pixels | width and height of the sender's free map area when `v=` was written; the receiver scales `hexPx` so the same piece of map fits its own screen. Only travel with `v=` |
| `m=` | INE 5-digit code | municipality pinned on the map without a sheet (`m=28028`), only when neither `c=` nor `p=` is open |
| `k=` | layer keys, comma-separated | map layers switched **off** (`k=caminos,recursos`; keys of `M.layers()`: `recursos`, `maravillas`, `rios`, `fronteras`, `carteles`, `nombres`, `caminos`). Left out while every layer is on |
| `ex=` | `<ds>,<x>,<y>,<logX><logY>,<sort>[,…]` | Explorer state (opens it, like `e=1`): dataset `munis` or `provs`, the two variables, two `0`/`1` flags for the log axes and the sort column (`-key` from the highest). Optional parts after those, in any order: size filter (`1000` or `20000`), rows left out (`x51-52`) and province filter (`p16`, municipalities only). Written by `T.explorer.state()`, read by `T.explorer.show()` |

Unknown or broken values are ignored without error.

## Browser storage (`localStorage`, all keys prefixed `taifas:`)

Per-viewer conveniences only (it can be empty or blocked; the site works without it). Values are JSON unless noted.

| key | written by | value |
|---|---|---|
| `taifas:lens` | ui/lenses.js | last lens key |
| `taifas:explorer` | ui/explorer.js | `{ds, x, y, logX, logY}`: last dataset and axes |
| `taifas:visited` | app.js | `true` after the first visit (no welcome «bando» again) |
| `taifas:topbar` | ui/topbar.js | plain string `"tesoro"` (default) or `"lideres"`: Tesoro del Reino or leaders per yield |
| `taifas:almanac` | ui/help.js | last Almanaque section read (`"como"`, `"fuentes"`...; the keys of `al=`): it reopens there |

## Tone guide (memes)

Spanish-from-Spain internet humor, affectionate, never mean or political: siesta, guiris, tapas y
bares, el cuñado que lo sabe todo, la abuela ("¡abrígate!"), España vaciada, rotondas, molinos de
Don Quijote, Mercadona, "Canarias en su cajita", "Sí, Teruel existe", Portugal as "Aquí hay
dragones", fiestas. No real living people, no political parties, no regional insults, no
impersonating brands (mentioning them as data is fine). The 4X look is generic: do not use any
existing game's name, logo, art, icons or UI.
