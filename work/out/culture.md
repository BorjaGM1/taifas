# culture — maravillas, patrimonio y capas curadas

- `muni.*.wd_lon/wd_lat/wd_id`: 8131/8131 municipios con coordenada Wikidata.
- `muni.*.bic`: 4042 municipios con ≥1 BIC (Wikidata, 19762 BIC localizados de 19999).

## Capas de puntos

- **unesco** (Patrimonio Mundial UNESCO): 50 items; campos name, type, year, whsId, nComponents, wdId; fuente `wikidata`.
- **unescoParts** (Componentes de bienes UNESCO): 1153 items; campos name, whsId, componentId; fuente `wikidata`.
- **nationalParks** (Parques Nacionales): 16 items; campos name, visitors, year, declared, id; fuente `oapn_visitantes`.
- **topVisited** (Monumentos y museos más visitados): 16 items; campos name, visitors, year, kind, sourceNote, id; fuente `curated_visits`.
- **laliga** (LaLiga EA Sports 2025-26): 20 items; campos name, stadium, capacity, id; fuente `curated`.
- **doWine** (Denominaciones de Origen de vino): 69 items; campos name, category, town, muni; fuente `eswiki_vinos`.
- **doJamon** (Jamón con DOP/IGP): 6 items; campos name, category, town, muni; fuente `curated`.
- **fiestas** (Fiestas de Interés Turístico Internacional): 84 items; campos name, town, month, declared, muni; fuente `eswiki_fiti`.
- **memeSpots** (Lugares meme (pero verdad)): 13 items; campos name, flavor, id; fuente `curated`.

## Notas / fallos

- Coordenadas Wikidata (P625) para 8131 de 8131 municipios INE; sin coordenada: ninguno.
- 57 códigos P772 de Wikidata no están en munis.json (municipios extintos/fusionados); se incluyen igualmente.
- BIC: 19999 elementos en Wikidata con P1435 = BIC (Q23712), BCIN catalán (Q1019352), BIC Navarra (Q66087628) o BIC genérico (Q26932982); 19762 localizados en un municipio vía P131 (1-2 niveles). 4042 municipios con ≥1. Cobertura de Wikidata incompleta frente al Registro General de BIC del Ministerio de Cultura: usar como índice relativo, no como recuento oficial. Municipios sin dato = 0 o desconocido.
- UNESCO: 50 bienes Patrimonio Mundial con participación española (IDs WHC distintos vía Wikidata P757). whc.unesco.org bloquea descargas automáticas (Cloudflare 403), así que tipo se deriva de los criterios (P2614) y año de P1435/P580. Para bienes transnacionales el punto se sitúa en España (Almadén; Hayedo de Montejo para los hayedos, año = extensión española 2017). Capa 'unescoParts': 1153 componentes con coordenadas en España (P757 'NNN-xxx').
- Parques nacionales: 16/16. visitantes 2025 del informe OAPN 'Visitantes a los Parques Nacionales Españoles. Año 2025' (total Red 15.810.283 ≈ 15.810.283 publicado). Coordenadas Wikidata; Sierra de las Nieves declarado PN en 2021.
- topVisited: cifras curadas de memorias/notas oficiales de cada institución (año indicado por item); 10 con cifra, 6 a null por no tener dato publicado verificable. Años distintos entre items: no comparar al detalle.
- LaLiga 2025-26: 20 clubes (curado). Estadio y coordenadas de Wikidata; aforo = P1083 (rango preferente o el más reciente). El Betis juega 2025-26 en La Cartuja por obras del Villamarín; el Barça volvió al Camp Nou en noviembre de 2025 con aforo parcial (el aforo de Wikidata es el nominal del proyecto).
- doWine: 69 DOP vínicas (DO/DOCa) según es.wikipedia 'Anexo:Vinos de España' (lista basada en el buscador DOP del MAPA, revisión ~2016; pueden faltar DO más recientes y se omiten Vinos de Pago, Vinos de Calidad, IGP y la DO 'Cataluña' de ámbito regional). El punto es una localidad de referencia curada de la zona (no el polígono de la DO).
- doJamon: 5 DOP + IGP Trevélez (curado); Dehesa de Extremadura abarca dehesas de Badajoz y Cáceres, el punto (Montánchez) es solo referencia.
- fiestas: 84 Fiestas de Interés Turístico Internacional (lista de es.wikipedia con referencia BOE por fiesta, consultada nov-2026; incluye declaraciones hasta 2026). Mes aproximado derivado de la fecha de celebración; punto = coordenada Wikidata del municipio sede (para fiestas multi-municipio, uno representativo).
- memeSpots: 13 lugares reales y conocidos (curado), con texto de sabor; sin cifras.
