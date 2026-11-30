# TAIFAS

España en hexágonos: datos públicos reales con alma de juego de estrategia.

Un mapa de España en 5.893 casillas hexagonales, pintado con 38 fuentes públicas (INE, IGN, AEMET, Eurostat,
OpenStreetMap, Wikidata…) y contado como un mapa de Civilization VI: lentes, rendimientos, recursos,
maravillas y asesores. Los números son de verdad y cada uno lleva su fuente. Inspirado en
[usaciv](https://karpathy.ai/usaciv/), de Andrej Karpathy.

## Qué hay en la web

- **Mapa** con terreno, ciudades, carreteras, ferrocarril y AVE, y 38 **lentes** que recolorean las casillas con un dato.
- **Fichas** de 432 ciudades y de las 52 provincias, y un **Inspector** de cada casilla.
- **Consejo** de nueve asesores, cada uno con sus cuentas y su lente.
- **Explorador** para cruzar dos variables entre los 8.131 municipios o las provincias.
- **Almanaque** con el método, las lentes, los recursos, las 88 maravillas y todas las fuentes.
- **Compartir**: el enlace recuerda la vista, la lente y lo que esté abierto.

## Cómo está hecho

JavaScript sin framework ni dependencias, sobre un `<canvas>`. Todo acaba en un solo HTML más nueve JSON de datos.

```
site/src/        código de la web (index.html, style.css, map.js, util.js, app.js y ui/*.js)
site/data/       los nueve JSON que lee la web (ya construidos y versionados)
site/build.py    junta src/ en site/dist/index.html y copia los datos
site/qa/         comprobación automática en varias pantallas
work/scripts/    descarga y cálculo de los datos, una carpeta por tema
work/out/        resultado intermedio de cada tema
work/CONTRACT.md formato de los datos y parámetros del enlace
```

## Construir y ver en local

Solo hace falta Python 3:

```bash
python3 -I site/build.py --preview
```

```bash
python3 -m http.server 8890 --directory site/dist
```

Y abrir <http://127.0.0.1:8890/preview.html>. `dist/index.html` es un fragmento sin `<html>` ni `<body>`, pensado para
incrustarse; `preview.html` es la misma página con su esqueleto, solo para probar.

## Comprobar

`site/qa/check.mjs` abre la web en cuatro tamaños de pantalla, guarda capturas y falla si hay errores de consola.
Necesita `playwright-core` y Chrome. Busca `playwright-core` en la carpeta que diga `PLAYWRIGHT_FROM` (la ruta de un
`package.json` que lo tenga instalado al lado); sin esa variable usa una ruta local fija.

```bash
node site/qa/check.mjs --dist site/dist --port 8890 --out /tmp/taifas-qa --viewports desktop,laptop,mobile,landscape
```

## Rehacer los datos

Los JSON de `site/data/` ya están en el repositorio; no hace falta rehacerlos para trabajar en la web. Las descargas
en bruto (`work/raw/`, unos 2,4 GB) no se versionan. El orden completo, tema por tema, está en
`work/CONTRACT.md` («Rebuilding the data»). En corto:

```bash
uv venv work/.venv && uv pip install --python work/.venv/bin/python -r work/requirements.txt
```

```bash
work/.venv/bin/python -I work/scripts/fetch_inputs.py
```

El segundo baja las 26 entradas que no tienen descargador propio (tablas del INE, SEPE, Eurostat, Natural Earth,
E-OBS…) y lleva la URL de cada una; con `--check` las compara con lo que hay en disco sin tocar nada. Después va cada
tema (`work/scripts/<tema>/`) y, al final, el paso que convierte `work/out/` en `site/data/`:

```bash
work/.venv/bin/python -I work/scripts/join/build_site_data.py
```

```bash
work/.venv/bin/python -I work/scripts/join/patch_site_data.py site/data
```

Cada script guarda lo que descarga y no lo vuelve a pedir: para actualizar una fuente se borra su fichero en
`work/raw/` y se repite el paso. La insolación de AEMET pide una clave propia en un archivo `.env`
(`AEMET_API_KEY=…`), que no se versiona.

## Fuentes y licencias de los datos

Las 38 fuentes, con año, licencia y para qué se usa cada una, están en el Almanaque de la web y en
`site/data/meta.json` (`sources`). Cada dato conserva la licencia de su fuente. Dos que conviene tener presentes:
OpenStreetMap es ODbL 1.0 y E-OBS solo admite uso no comercial con atribución.

Ninguna cifra es inventada: si una fuente falló, el dato se dejó fuera y se dice en las notas del Almanaque.
