"""The choices a data refresh has to revisit, in one place. The topic scripts import them from here.

Everything else that looks like a year in the scripts is not a vintage: 2001 and 2021 are the baselines of the
«España Vaciada» and «Boom post-pandemia» lenses, and the climate window (2015-2024, tied to the E-OBS file) and the fire
years (2016-2025) are design choices of scripts/climate: changing them is reworking that topic, not refreshing it.
The Padrón year is not here either: it is read from the data (the last year in INE table 29005).
"""
GDP_YEAR = "2024"       # INE Contabilidad Regional: last year with provincial GDP (economy/build.py)
DIRCE_YEAR = "2025"     # INE DIRCE: companies at 1 January of that year (economy/build.py)
TOURISM_YEAR = "2025"   # INE hotel and apartment surveys: last year with its 12 months (economy/build.py)
SEPE_YEAR = 2026        # SEPE registered unemployment: the file of that year; its latest month is used
                        # (fetch_inputs.py downloads paro_<year>.csv, economy/build.py reads it)
SUN_PATTERN = "power"   # sun lens: spatial pattern that calibrate_sun.py rescales with AEMET normals.
                        # "power" = NASA POWER (the published data); "om" = Open-Meteo ERA5, needs fetch_sun.py first

# INE tables that socio/build.py and the join read (https://www.ine.es/jaxiT3/Tabla.htm?t=<id>)
INE_SOCIO_TABLES = [
    29005,                  # Padrón: population by municipality since 1996
    30824, 37677, 30832,    # ADRH by municipality: income, Gini and P80/P20, demographic indicators
    53689, 53688, 53776,    # ADRH: the same three for provinces and regions
    77117, 67223, 77157, 77116,   # basic demographic indicators by province: life expectancy, births, mean age, mother's age
    65349,                  # EPA: unemployment rate by province
]
