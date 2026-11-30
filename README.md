# TAIFAS

España en hexágonos: datos públicos reales con alma de juego de estrategia.

Un mapa de España en 5.893 casillas hexagonales, pintado con 38 fuentes públicas (INE, IGN, AEMET, Eurostat,
OpenStreetMap, Wikidata…) y contado en el idioma de los juegos de conquistar el mundo: lentes, rendimientos, recursos,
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
Necesita `playwright-core` y Chrome; hoy lo busca en una ruta local fija (línea `createRequire` del guion), que hay
que cambiar en otra máquina.

```bash
node site/qa/check.mjs --dist site/dist --port 8890 --out /tmp/taifas-qa --viewports desktop,laptop,mobile,landscape
```

## Rehacer los datos

Los JSON de `site/data/` ya están en el repositorio; no hace falta rehacerlos para trabajar en la web. Las descargas
en bruto (`work/raw/`) no se versionan. El pipeline pide un entorno de Python con numpy, shapely, pyproj, requests y
pillow en `work/.venv` (tampoco se versiona). El último paso, que convierte `work/out/` en `site/data/`, es:

```bash
work/.venv/bin/python -I work/scripts/join/build_site_data.py
```

```bash
work/.venv/bin/python -I work/scripts/join/patch_site_data.py site/data
```

Los pasos anteriores están en `work/scripts/<tema>/` y se describen en `work/CONTRACT.md`. La insolación de AEMET pide
una clave propia en un archivo `.env` (`AEMET_API_KEY=…`), que no se versiona.

## Fuentes y licencias de los datos

Las 38 fuentes, con año, licencia y para qué se usa cada una, están en el Almanaque de la web y en
`site/data/meta.json` (`sources`). Cada dato conserva la licencia de su fuente. Dos que conviene tener presentes:
OpenStreetMap es ODbL 1.0 y E-OBS solo admite uso no comercial con atribución.

Ninguna cifra es inventada: si una fuente falló, el dato se dejó fuera y se dice en las notas del Almanaque.
