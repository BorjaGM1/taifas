# ways — caminos del mapa (carreteras, ferrocarril y AVE)

Script: `work/scripts/geo/ways.py` (`--preview PNG` dibuja las tres capas como comprobación). Descargas con caché en
`work/raw/geo/ne_roads/`, `ne_railroads/` y `renfe_gtfs/`. Salida: `work/out/ways.json`; el join copia `roads`, `rail` y
`ave` a `site/data/geo.json` (una capa que no llega no crea su clave).

## Capas
Cada capa es una lista de cadenas y cada cadena una lista de ids de casilla (`hexes.json`) en la que cada id es vecino
del anterior (al menos dos ids). Las cadenas de una capa no comparten ninguna arista: se cortan en los cruces.

| clave | fuente | cadenas | casillas | aristas |
|---|---|---|---|---|
| roads | Natural Earth 1:10m Roads v5.0.0, tipos Major Highway y Secondary Highway (284 + 217 tramos) | 526 | 2.219 | 2.382 |
| rail | Natural Earth 1:10m Railroads v4.1.0, todas las líneas (463 tramos en la caja de la malla) | 253 | 1.484 | 1.534 |
| ave | Renfe GTFS de alta velocidad y larga distancia: AVE, AVLO, AVE Euromed, AVANT y AVANT EXP (2.495 viajes, 75 estaciones) | 27 | 421 | 422 |

Comprobación (pasos por las cadenas, ±1 casilla en cada extremo): Madrid-Zaragoza 34 / 41 / 32, Zaragoza-Barcelona
30 / 36 / 35, Madrid-Sevilla 55 / 65 / 50, Madrid-Valencia 40 / 49 / 34 (carretera / ferrocarril / AVE).

## Cómo se hace el AVE
El GTFS no trae `shapes.txt`: no se publica el trazado. Se une cada par de estaciones seguidas de un viaje con una recta
entre los centros de sus casillas (103 pares). Un salto exprés que se salta estaciones se quita si la cadena con
paradas es como mucho un 60 % más larga, probando primero los pares con menos viajes: la vía real lleva todos los
trenes que paran en las dos estaciones (Santiago-Ourense, 214 viajes, se queda; Vilagarcía-Ourense, 10 viajes por
Santiago, se va). Quedan 61 tramos; se han quitado 42, entre ellos Madrid-Murcia, Cuenca-Ciudad Real, León-Valladolid,
Vilagarcía-Ourense y Orihuela-Murcia, que en la ronda 3 salían como vía recta inexistente (unos 760 km).
Una recta que se mete en el mar se cambia por el camino con menos casillas de tierra entre las dos estaciones (el más
pegado a la recta): solo pasa con Camp de Tarragona-Castelló, cuya recta cruza el golfo de Sant Jordi y quedaba cortada
en la punta del delta del Ebro; ahora va por L'Aldea en 19 pasos, los mismos que la recta.

## Qué es aproximado
- Natural Earth 1:10m redondea: el ferrocarril pasa por la casilla de al lado en Málaga, León, Toledo, Pamplona,
  Badajoz y Huelva, y la carretera en Murcia, Alicante y Huelva.
- El AVE acaba en la casilla de la estación, que en Sevilla, Málaga, León, Toledo y Santiago es la de al lado del icono
  de la ciudad. Los tramos son rectas entre estaciones (o el camino por tierra más corto), no el trazado de la vía.
- Componentes sueltos: carretera en Mallorca, Menorca, Ibiza, Gran Canaria y Tenerife; ferrocarril en Mallorca y un resto
  de 3 casillas en Llanes. El AVE es una sola red.
