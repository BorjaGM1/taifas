# economy — El Tesoro del Reino (PIB, ramas, empresas, turismo, I+D, paro)

Script: `work/scripts/economy/build.py` (rebuilds from cache in `work/raw/economy/`; `eurostat.py` is the JSON-stat helper).
Coverage detail per field: `work/scripts/economy/coverage.json`.

## Fields

| Level | Fields | Coverage | Source / year |
|---|---|---|---|
| prov | `gdp` (M€), `gdpPc` (€/hab) | 52/52 | INE CRE, tablas 82284/82285, 2024 |
| ccaa | `gdp`, `gdpPc` | 19/19 | INE CRE 2024 |
| prov | `gva`, `empTot`, `gvaPerWorker` | 52/52 | Eurostat nama_10r_3gva / 3empers, 2023 |
| prov | `gvaSh_*`, `gvaLq_*`, `empSh_*`, `empLq_*` for agri, ind (B-E), manuf (C), constr (F), trade (G-J), biz (K-N), pub (O-U) | 52/52 | Eurostat 2023, islands added up to 07/35/38 |
| muni | `biz` (total empresas) | 6 925 | INE DIRCE tabla 4721, 2025 |
| muni | `biz_ind/constr/comtrhost/serv` + `bizSh_*` | ~2 970–3 140 | same |
| muni | `biz_ict/fin/inmo/prof/edusan/otros` + `bizSh_*` | 1 098–1 322 | same |
| prov | all `biz*` (10 groups) | 52/52 | same |
| muni | `hotelNights`, `hotelTrav`, `hotelStay`, `hotelForeignSh`, `hotelMonths` | 134 puntos turísticos | INE EOH tabla 2078, 2025 |
| muni | `aptNights`, `aptTrav`, `aptStay`, `aptForeignSh`, `aptMonths` | 90 puntos | INE EOAP tabla 2082, 2025 |
| prov | `hotelNights`, `hotelTrav`, `hotelStay`, `hotelForeignSh` | 52/52 | INE EOH tabla 2074, 2025 (12 months) |
| ccaa | the same hotel fields | 19/19 | same |
| prov | `aptNights`, `aptTrav`, `aptForeignSh` | 48/52 | INE EOAP tabla 2063 (only the provinces with the most nights) |
| ccaa | `rd_pct_gdp` | 19/19 | Eurostat rd_e_gerdreg (INE data), 2024 |
| muni | `unempReg` + by sector (`unempRegAgri/Ind/Constr/Serv/NoJob`) | 6 548 (total) | SEPE, octubre 2026 |
| prov | `unempReg` (sum of the municipalities), `unempRegLt5Munis` | 52 | same |

There is an extra top-level block, `nat`: Spain's values and shares (`bizSh_*`, `gvaSh_*`, `empSh_*`, `gdp`, `rd_pct_gdp`, …). It gives `citizens.natShare` and lets you compute LQs. For a muni, LQ = `bizSh_g / nat.bizSh_g`.
"Guiri" share (`*ForeignSh`) = overnight stays by people living abroad / total overnight stays.

## What failed or has limits

- **GVA/employment by branch**: at NUTS3 Eurostat only publishes 7 branches (A, B-E, C, F, G-J, K-N, O-U). The finer breakdown (J, K, L, M_N, O-Q, R-U) only exists at NUTS2, so the provinces don't get it.
- **Municipal DIRCE**: INE publishes the total for 6 925 municipalities. For 1 211 it publishes "." and they are left out. The full 9-group breakdown covers about 1 100–1 300 municipalities and the 4-group one about 3 000; the rest only have the total. `serv` = services excluding trade, transport and hospitality.
- **Tourist points**: 44 hotel points and 35 apartment points have fewer than 12 months published, because they are seasonal or have hidden values. Their figure is the sum of the published months; check `hotelMonths`/`aptMonths`. 4 hotel points and 17 apartment points have every value hidden and are left out.
- **R&D**: INE's I+D operation does not expose its tables through the Tempus API, so Eurostat rd_e_gerdreg is used, which carries INE's own figures.
- **Registered unemployment**: 1 587 municipalities appear as "<5" and are left out. At province level the figure is the sum of the published municipalities.
- **Social Security affiliates by municipality**: not included, because no stable open file was found.
