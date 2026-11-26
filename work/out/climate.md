# climate — clima y catástrofes naturales

Agente `climate`. Salida: `work/out/climate.json` (solo capas de puntos; sin datos muni/prov/ccaa).

## Capas

- **climateGrid**: 893 puntos (Baleares (ERA5) 10, Canarias (E-OBS) 5, Canarias (ERA5) 10, Ceuta (NASA POWER) 1, Melilla (NASA POWER) 1, Península (E-OBS) 866)
  - campos: `tmaxJul` [19.2…38.0], `tminJan` [-5.0…16.7], `precipYear` [56…2113], `sunHours` [3759…4153], `hotDays` [0.0…72.0], `frostDays` [0.0…155.5]
- **sunGrid**: 90 puntos con sunHours [3759…4153] h/año
- **quakes**: 9893 terremotos M≥3 (M≥5: 33, máx M6.4); campos name, mag, year, depth (km)
- **fires**: 7365 áreas quemadas EFFIS 2016-2025; campos name (municipio (provincia)), ha, year

## Notas / fallos

- climateGrid: 893 puntos. Península (+ islas sin datos ERA5): celdas E-OBS v31.0e 0,25° (interpolación de estaciones ECA&D/AEMET) que tocan territorio español (≥0,5% de la celda), periodo 2015-01-01..2024-12-31; si el centro cae fuera de España se usa un punto interior. Islas: E-OBS casi no tiene celdas de tierra (5 en Baleares, 5 en Canarias). Baleares = 10 puntos Open-Meteo ERA5/ERA5-Land (malla 0,25°, mismo periodo) en lugar de E-OBS. Canarias = 5 celdas E-OBS + 10 puntos ERA5 (malla 0,2°; los otros 5 puntos previstos no se pudieron bajar: cuota diaria agotada). Ceuta y Melilla: NASA POWER (MERRA-2, ~0,5°, celda muy marina: mínimas algo altas), mismo periodo.
- Plan original (Open-Meteo para toda la malla 0,25°, ~946 puntos) inviable: 10 años x 4 variables cuestan ~60-70 'API calls' por punto y el límite gratuito es 5.000/hora y 10.000/día; se agotó la cuota horaria tras ~70 puntos. Comprobación en esos 70 puntos (Andalucía): ERA5 - E-OBS = tmaxJul -0,4 °C, tminJan -0,2 °C, precip +58 mm, hotDays +1,5, frostDays +6 → fuentes compatibles.
- hotDays/frostDays/precipYear se normalizan a 365,25 días con los días válidos; tmaxJul/tminJan = media de todos los julios/eneros 2015-2024.
- sunHours: E-OBS no tiene insolación. En climateGrid solo está en puntos ERA5 (islas; null en el resto). Capa aparte 'sunGrid' con todos los puntos Open-Meteo obtenidos: solo 70 en el sur de Andalucía (0,25°) + Baleares + Canarias; la malla de 1° prevista para toda la península NO se pudo bajar (cuota diaria agotada; relanzar mañana con LATTICE=lattice2.json fetch_climate.py y re-ejecutar assemble.py). NO sirve para una lente nacional. sunshine_duration del modelo (radiación directa >120 W/m²) sobreestima ~25-30% frente a heliógrafos AEMET: úsese para comparar zonas, no como cifra oficial.
- quakes: 3822 eventos USGS + 6071 añadidos de EMSC (USGS casi no lista M3-4 en Iberia desde ~2010; 1715 duplicados descartados: <90 s y <0,6°). Filtro: M≥3,0, 1980-hoy, a ≤0,5° del territorio español (incluye mar de Alborán y algo del norte de Marruecos junto a Melilla). Catálogo IGN no tiene API sencilla (formulario Liferay): no usado directamente, aunque EMSC incorpora sus localizaciones.
- fires: EFFIS (Copernicus EMS) áreas quemadas cartografiadas por satélite (MODIS/VIIRS/Sentinel-2), WFS capas modis.ba.poly.2016..2025, COUNTRY=ES; centroide interior del polígono. El WFS no ofrece años anteriores a 2016. EFFIS solo cartografía incendios de cierto tamaño (~≥30 ha; más pequeños en años recientes), así que no es la estadística oficial EGIF del MITECO. 2025 puede estar incompleto/provisional.
- fires por año (n / ha): 2016: 128 / 52.730, 2017: 322 / 131.050, 2018: 104 / 12.789, 2019: 424 / 66.408, 2020: 472 / 64.286, 2021: 900 / 91.307, 2022: 1490 / 315.705, 2023: 1397 / 101.184, 2024: 769 / 47.607, 2025: 1359 / 401.266
- NASA FIRMS no usado (requiere clave). Embalses: no es tarea de este agente.
