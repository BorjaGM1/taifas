# censo — estudios superiores y población de 16 a 64 años (INE, Censo anual de población)

Script: `work/scripts/socio/censo.py` (descargas con caché en `work/raw/socio/censo2021/`). Salida: `work/out/censo.json`,
fuente `ine_censo`. Lo usa el join para las lentes «Titulados superiores» (`eduHigher`) y «Paro registrado»
(`unempRegPct` = paro registrado del SEPE / `pop1664` × 100).

## Campos
| campo | descripción | año | municipios | provincias |
|---|---|---|---|---|
| pop15 | residentes de 15 años o más | 2024 | 7.564 | 52 |
| eduHigherN | de ellos, con estudios superiores terminados (universidad o FP de grado superior) | 2024 | 7.564 | 52 |
| eduHigher | eduHigherN / pop15 × 100 | 2024 | 7.564 | 52 |
| pop1664 | residentes de 16 a 64 años a 1 de enero | 2026 | 8.132 | 52 |

Estudios: las 52 tablas provinciales «Población de 15 y más años por sexo y nivel de estudios (agrupado)» de la
operación 463 (serie anual desde el Censo 2021). 16 a 64 años: tabla 68540 por la API Tempus del INE.

## Qué falta o es aproximado
- El INE no publica los estudios de 568 municipios muy pequeños (secreto estadístico): se quedan sin valor. Nunca se
  reparte el dato provincial entre sus municipios.
- La lente de estudios por comunidad (Eurostat, 25-64 años) sigue aparte: mide otra cosa (desde los 15 años aquí,
  también los que aún estudian). Cada lente remite a la otra en su nota.
- Paro registrado: el SEPE oculta la cifra de los municipios con entre 1 y 4 parados («<5», 1.587 en octubre de 2026) y
  sí publica los ceros (518). Cerdedo-Cotobade (36902) no viene en el fichero del SEPE, que aún trae Cerdedo y Cotobade
  por separado: sale sin dato (1.588 sin dato en total).
