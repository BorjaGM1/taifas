# Licencias de los datos

El código de este repositorio es MIT (ver `LICENSE`). **Los datos no**: `site/data/`, `work/out/` y los ficheros de
`work/raw/` que van en el repositorio son obras derivadas de las fuentes de abajo, y cada dato conserva la licencia de
la suya. Si reutilizas los datos, la atribución y las condiciones de cada fuente van contigo. Dos que condicionan más
que el resto:

- **OpenStreetMap** es ODbL 1.0: atribución a «© OpenStreetMap contributors» y, si publicas una base de datos
  derivada, bajo la misma licencia.
- **E-OBS** solo admite uso no comercial, con atribución.

La misma lista, con el año, la fecha de descarga y para qué se usa cada fuente, está en el Almanaque de la web
(«Fuentes») y en `site/data/meta.json` (`sources`). Este fichero lo escribe `work/scripts/join/licenses_md.py`.

## Territorio

| Fuente | Quién la publica | Licencia |
|---|---|---|
| [es-atlas 0.6.0: municipios, provincias y comunidades (lindes del IGN/CNIG)](https://github.com/martgnz/es-atlas) | es-atlas / IGN | ISC (datos: CC BY 4.0, IGN) |
| [Teselas de relieve Terrain Tiles (Terrarium, nivel 9)](https://registry.opendata.aws/terrain-tiles/) | AWS Open Data / Mapzen | Varias licencias abiertas (ver la atribución de Mapzen) |
| [CORINE Land Cover 2018 (servicio WMS INSPIRE de Ocupación del Suelo del IGN)](https://servicios.idee.es/wms-inspire/ocupacion-suelo) | EEA Copernicus / IGN-CNIG | CC BY 4.0 (scne.es) |
| [Natural Earth: ríos a escala 1:10 millones (y suplemento europeo)](https://github.com/nvkelso/natural-earth-vector) | Natural Earth | Dominio público |
| [Natural Earth: países (Admin 0)](https://www.naturalearthdata.com/) | Natural Earth | Dominio público |
| [Wikidata: superficie (P2046) y altitud (P2044) de los municipios por código INE (P772)](https://query.wikidata.org/) | Wikidata | CC0 |
| [Natural Earth: carreteras a escala 1:10 millones](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/roads/) | Natural Earth | Dominio público |
| [Natural Earth: ferrocarriles a escala 1:10 millones](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/railroads/) | Natural Earth | Dominio público |
| [Renfe: horarios de alta velocidad, larga distancia y media distancia (GTFS)](https://data.renfe.com/dataset/horarios-de-alta-velocidad-larga-distancia-y-media-distancia) | Renfe | CC BY 4.0 |

## Gente

| Fuente | Quién la publica | Licencia |
|---|---|---|
| [Cifras oficiales de población (revisión del Padrón municipal) 1996-2025](https://www.ine.es/jaxiT3/Tabla.htm?t=29005) | INE | Aviso legal INE (reutilización con cita de la fuente) |
| [Atlas de Distribución de Renta de los Hogares (ADRH)](https://www.ine.es/jaxiT3/Tabla.htm?t=30824) | INE | Aviso legal INE (reutilización con cita de la fuente) |
| [Encuesta de Población Activa: tasa de paro por provincia](https://www.ine.es/jaxiT3/Tabla.htm?t=65349) | INE | Aviso legal INE (reutilización con cita de la fuente) |
| [Indicadores Demográficos Básicos (por provincia)](https://www.ine.es/jaxiT3/Tabla.htm?t=77117) | INE | Aviso legal INE (reutilización con cita de la fuente) |
| [Población por nivel de estudios y región NUTS 2 (edat_lfse_04)](https://ec.europa.eu/eurostat/databrowser/view/edat_lfse_04/default/table) | Eurostat | CC BY 4.0 |
| [Censo anual de población: nivel de estudios (2024) y población de 16 a 64 años (2026) por municipio](https://www.ine.es/jaxiT3/Tabla.htm?t=68540) | INE | Aviso legal INE (reutilización con cita de la fuente) |

## Economía

| Fuente | Quién la publica | Licencia |
|---|---|---|
| [Contabilidad Regional de España (PIB provincial, 2024)](https://www.ine.es/jaxiT3/Tabla.htm?t=82284) | INE | INE: reutilización con cita de la fuente |
| [Valor añadido bruto a precios básicos por región NUTS 3 (nama_10r_3gva)](https://ec.europa.eu/eurostat/databrowser/view/nama_10r_3gva/default/table) | Eurostat | CC BY 4.0 |
| [Empleo por región NUTS 3 (nama_10r_3empers)](https://ec.europa.eu/eurostat/databrowser/view/nama_10r_3empers/default/table) | Eurostat | CC BY 4.0 |
| [DIRCE: empresas por municipio y actividad principal (2025)](https://www.ine.es/jaxiT3/Tabla.htm?t=4721) | INE | INE: reutilización con cita de la fuente |
| [Encuesta de Ocupación Hotelera 2025](https://www.ine.es/jaxiT3/Tabla.htm?t=2074) | INE | INE: reutilización con cita de la fuente |
| [Encuesta de Ocupación en Apartamentos Turísticos 2025](https://www.ine.es/jaxiT3/Tabla.htm?t=2082) | INE | INE: reutilización con cita de la fuente |
| [Gasto en I+D por sector y región NUTS 2 (rd_e_gerdreg)](https://ec.europa.eu/eurostat/databrowser/view/rd_e_gerdreg/default/table) | Eurostat (datos INE, Estadística sobre actividades de I+D) | CC BY 4.0 |
| [Paro registrado por municipios (SEPE, fichero mensual)](https://sede.sepe.gob.es/es/portaltrabaja/resources/sede/datos_abiertos/datos/Paro_por_municipios_2026_csv.csv) | SEPE | Datos abiertos SEPE (reutilización con cita) |

## Clima

| Fuente | Quién la publica | Licencia |
|---|---|---|
| [Open-Meteo: API de tiempo histórico (reanálisis ERA5 / ERA5-Land)](https://open-meteo.com/en/docs/historical-weather-api) | Open-Meteo / Copernicus C3S (ECMWF) | CC BY 4.0 |
| [E-OBS v31.0e: malla diaria de 0,25° (media del conjunto)](https://surfobs.climate.copernicus.eu/dataaccess/access_eobs.php) | ECA&D / KNMI / Copernicus C3S | E-OBS: uso no comercial con atribución (ECA&D / UERRA / C3S) |
| [NASA POWER: API diaria por punto (MERRA-2)](https://power.larc.nasa.gov/) | NASA LaRC | Dominio público (NASA) |
| [Catálogo de terremotos ComCat del USGS (servicio FDSN)](https://earthquake.usgs.gov/fdsnws/event/1/) | U.S. Geological Survey | Dominio público |
| [Catálogo de terremotos del EMSC-CSEM (servicio FDSN)](https://www.seismicportal.eu/) | European-Mediterranean Seismological Centre | CC BY 4.0 |
| [EFFIS: áreas quemadas (Servicio de Gestión de Emergencias de Copernicus)](https://effis.jrc.ec.europa.eu/applications/data-and-services) | JRC / Comisión Europea | Política de datos de Copernicus EMS / EFFIS (uso libre con atribución) |
| [Valores climatológicos normales 1991-2020 (insolación) de las estaciones principales](https://opendata.aemet.es/) | AEMET OpenData | Reutilización con atribución (© AEMET) |
| [NASA POWER, climatología: índice de claridad mensual (ALLSKY_KT, CERES), para el patrón de horas de sol](https://power.larc.nasa.gov/) | NASA Langley Research Center | Uso libre con atribución (NASA POWER) |

## OpenStreetMap

| Fuente | Quién la publica | Licencia |
|---|---|---|
| [OpenStreetMap (consulta a la API Overpass, 2026-11-26)](https://www.openstreetmap.org/copyright) | © OpenStreetMap contributors | ODbL 1.0 |

## Wikidata, Wikipedia y listas hechas a mano

| Fuente | Quién la publica | Licencia |
|---|---|---|
| [Wikidata (consultas SPARQL)](https://query.wikidata.org/) | Wikimedia Foundation | CC0 |
| [Visitantes a los Parques Nacionales Españoles. Año 2025](https://www.miteco.gob.es/content/dam/miteco/es/parques-nacionales-oapn/red-parques-nacionales/desarrollo-socioeconomico/informes/Visitantes%20a%20los%20Parques%20Nacionales%20Espa%C3%B1oles.%20A%C3%B1o%202025.pdf) | OAPN / MITECO | Reutilización datos públicos (Ley 37/2007) |
| [Fiestas de Interés Turístico Internacional (lista de Wikipedia)](https://es.wikipedia.org/wiki/Fiesta_de_Inter%C3%A9s_Tur%C3%ADstico_Internacional) | Wikipedia en español (refs. BOE) | CC BY-SA 4.0 |
| [Anexo:Vinos de España (DO y DOCa)](https://es.wikipedia.org/wiki/Anexo:Vinos_de_Espa%C3%B1a) | Wikipedia en español (fuente MAPA) | CC BY-SA 4.0 |
| Visitantes de monumentos y museos (memorias y notas oficiales) | Varios (cada monumento cita el suyo) | Cita de datos publicados |
| Listas curadas (LaLiga 2025-26, jamón DOP/IGP, lugares meme) | TAIFAS (curado) | Lista hecha a mano |
