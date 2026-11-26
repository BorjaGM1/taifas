# geo: malla hexagonal y capas

**5893 hexágonos de tierra** (pointy, R = 5773.5 m, EPSG:3035). El hex (0,0) es el Kilómetro Cero (Puerta del Sol). 89 de ellos son de Canarias y van en su cajita.

## Archivos
- `grid.json`: columnar, formato documentado en `scripts/geo/geo.py`. Campos: id, q, r, x, y, lon, lat, inset, muni, muniName, prov, ccaa, landFrac, coast (389), river (941), elev/elevMax/elevMin/relief, terrain, cover, coverShare, clc. Cobertura de todos los campos: 5893/5893. `alias` cubre 274 celdas parcialmente terrestres.
- `munis.json`: los 8131 municipios del INE, más 52 provincias y 19 CCAA.
- `muni_hex_weights.json`: 8131 municipios, todos con 1 hex o más. Los pesos son áreas y suman 1. 24 municipios diminutos van al hex de su punto representativo.
- `geo_layers.json`: neighbors (Portugal «Aquí hay dragones», Francia, Andorra, Marruecos, Argelia, Gibraltar), 34 ríos, 6 etiquetas de mar, 52 etiquetas de provincia, insets y frame.
- `scripts/geo/geo.py`: funciones `project()`, `lonlat_to_hex(lon, lat, snap_km=0)`, `load_grid()`, `hex_neighbors()` y `hex_info()`.
- `grid_preview.png`: vista previa coloreada por terreno.

## Detalles
- Terreno: 2511 de llanura, 2240 de colinas, 1034 de montaña y 108 de alta montaña. Fuente: AWS Terrarium z9, 61 muestras por hex.
- Cubierta (CORINE 2018): cultivo 2461, matorral 1185, bosque 1169, dehesa 318, olivar y viñedo 305, pradera 298, desierto 67, urbano 53, humedal 19, nieve y roca 18.
- Cajita de Canarias: box [2258634, 1472128, 2780181, 1704201], desplazamiento dq = 41, dr = 63. Queda en el golfo de Cádiz/Atlántico, a 29 km de Portugal y 37 km de Marruecos.
- Islas y exclaves con hex forzado (11): Ceuta, Melilla, Llívia, Cabrera, Lobos, La Graciosa y las islas Atlánticas de Galicia.

## Qué falló o es aproximado
- Los servicios ArcGIS de la EEA (image.discomap.eea.europa.eu) dieron timeout. Se usó la capa CLC2018 del WMS INSPIRE del IGN (servicios.idee.es), con paleta CLC estándar a 90 m/px.
- es-atlas está cuantizado a 1e4 (~190 m). 12 municipios minúsculos colapsan a un punto y tienen `area_km2` = null. Las áreas son aproximadas.
- Islotes de menos de 0,05 km² (Columbretes, Alborán) no aparecen en es-atlas a esta resolución, así que no tienen hex.
- Los 81 condominios (53xxx) cuentan como tierra, pero no son municipios.
