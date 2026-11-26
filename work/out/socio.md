# socio — población y renta (INE + Eurostat)

Script: `work/scripts/socio/build.py` (descargas cacheadas con `dl.py` en `work/raw/socio/`).

## Municipios (8 132 vigentes en 2025)
| campo | descripción | año | cobertura |
|---|---|---|---|
| pop | población oficial a 1 de enero (INE t29005) | 2025 | 8 132 |
| pop2001 | población 2001 (misma tabla) | 2001 | 8 103 |
| popChange | % variación 2001→2025 (lente España vaciada) | 2025 | 8 103 |
| popPeakYear | año de máxima población 1996-2025 | — | 8 132 |
| incomePerson / incomeHousehold | renta neta media por persona / hogar (ADRH t30824) | 2024 | 8 052 |
| incomeMedianUC | mediana renta por unidad de consumo (ADRH) | 2024 | 6 713 |
| gini / p80p20 | Gini y P80/P20 (ADRH t37677) | 2024 | 6 724 |
| age65, under18, foreign, ageMean, hhSize, hhSingle | indicadores demográficos ADRH (t30832); foreign = 100 − % españoles | 2024 | 8 132 |

## Provincias (52)
unemp (EPA t65349, media 2025), unempLastQ (2026T3), lifeExp (t77117, 2025), birthRate (t67223, 2025, ‰),
ageMeanProv (t77157, 2026), motherAge (t77116, 2025), tertiary (Eurostat edat_lfse_04 2025, nivel CCAA
repetido), más agregados ADRH 2024 (incomePerson, incomeHousehold, incomeMedianUC, gini, p80p20, age65,
foreign) de las tablas 53689/53688/53776. Todas con 52/52.

## CCAA (19)
Agregados ADRH 2024 (mismas claves) + tertiary (NUTS2) 19/19.

## Incidencias
- 80 municipios sin renta ADRH (secreto estadístico en municipios diminutos o de reciente creación); Gini sólo en 6 724.
- 29 municipios sin pop2001 (creados después de 2001). 4 municipios fusionados (15026, 15063, 36011, 36012) excluidos.
- Estudios superiores sólo existe a NUTS2 (CCAA); Ceuta/Melilla con muestra pequeña y volátil.
- % extranjeros y % 65+ municipales proceden del ADRH (ref. 2024), no de la Estadística del Padrón continuo (2025): una sola tabla nacional cubre todos los municipios con ambos indicadores.
