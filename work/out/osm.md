# osm — puntos de interés de OpenStreetMap

Fuente: © OpenStreetMap contributors (ODbL), vía Overpass API, 2026-11-26. Área: ISO3166-1=ES (incluye Baleares, Canarias, Ceuta, Melilla).

| capa | items | con nombre | descripción |
|---|---:|---:|---|
| bars | 42441 | 39074 | amenity=bar\|pub\|biergarten |
| cafes | 24533 |  | amenity=cafe (solo coordenadas) |
| restaurants | 66094 |  | amenity=restaurant (solo coordenadas) |
| churches | 38934 | 35496 | amenity=place_of_worship + religion=christian |
| cathedrals | 122 | 108 | building=cathedral o place_of_worship con nombre ~ (Con)catedral/Katedral |
| monasteries | 807 | 688 | amenity=monastery \| historic=monastery \| building=monastery |
| castles | 3039 | 2856 | historic=castle; con castle_type: 1320 |
| airports | 54 | 54 | aeroway=aerodrome + iata |
| ports | 114 | 114 | landuse=port \| industrial=port \| harbour=yes (sin marinas), solo con nombre |
| marinas | 558 | 474 | leisure=marina |
| powerplants | 5527 | 2611 | power=plant; mw de plant:output:electricity; con MW: 2056 |
| solarFarms | 3645 | 951 | power=plant + plant:source contiene solar |
| windTurbines | 22449 |  | power=generator + generator:source=wind (solo coordenadas) |
| universities | 1174 | 1090 | amenity=university |
| stadiums | 1338 | 1003 | leisure=stadium; con aforo: 35 |
| military | 1369 | 773 | landuse=military \| military=base\|barracks\|naval_base\|airfield |
| roundabouts | 44011 |  | junction=roundabout; tramos de vía a < 60 m fusionados en una rotonda (solo coordenadas) |
| mercadona | 1661 | 1659 | shop=supermarket + brand/name ~ Mercadona |
| lidl | 729 | 727 | shop=supermarket + brand/name ~ Lidl |
| lighthouses | 533 | 318 | man_made=lighthouse |
| mines | 5739 | 1667 | landuse=quarry \| man_made=mineshaft |
| beaches | 4760 | 4760 | natural=beach con nombre |
| bullrings | 967 | 361 | building=bullring \| leisure=bullring \| sport=bullfighting |
| museums | 4174 | 4036 | tourism=museum |

## Notas

- roundabouts: 128039 vías OSM junction=roundabout agrupadas en 44011 rotondas estimadas (fusión de tramos a < 60 m).
- beaches: solo 2 playas llevan blue_flag=yes en OSM; campo bandera azul omitido (usar listado oficial ADEAC si se quiere).
- Ítems sin nombre llevan name=null. Capas cafes, restaurants, windTurbines y roundabouts son solo [lon, lat] (fields vacío).
- Coordenadas: nodo o centro (out center) de vías/relaciones, redondeadas a 4 decimales.
- mw: parseado de plant:output:electricity (W/kW/MW/GW); valores sin unidad o 'yes' quedan null.
