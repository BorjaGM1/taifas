# TAIFAS

España en hexágonos: datos públicos reales con alma de juego de estrategia. **<https://taifas.borjagm1.com>**

Un mapa de España en 5.893 casillas hexagonales, pintado con 38 fuentes públicas (INE, IGN, AEMET, Eurostat,
OpenStreetMap, Wikidata…) y contado como un mapa de Civilization VI: lentes, rendimientos, recursos,
maravillas y asesores. Los números son de verdad y cada uno lleva su fuente. Inspirado en
[usaciv](https://karpathy.ai/usaciv/), de Andrej Karpathy.

![El mapa con la lente de bares por 10.000 habitantes](docs/screenshot.png)

## Qué hay en la web

- **Mapa** con terreno, ciudades, carreteras, ferrocarril y AVE, y 38 **lentes** que recolorean las casillas con un dato.
- **Fichas** de 432 ciudades y de las 52 provincias, y un **Inspector** de cada casilla.
- **Consejo** de nueve asesores, cada uno con sus cuentas y su lente.
- **Explorador** para cruzar dos variables entre los 8.131 municipios o las provincias.
- **Almanaque** con el método, las lentes, los recursos, las 88 maravillas y todas las fuentes.
- **Compartir**: el enlace recuerda la vista, la lente y lo que esté abierto.

## Empezar

Para ver la web en local solo hace falta Python 3 y `make`:

```bash
make serve
```

y abrir <http://127.0.0.1:8890/preview.html>. Los datos ya vienen construidos en el repositorio.

| | |
|---|---|
| `make build` | junta `site/src/` en `site/dist/index.html` y copia los datos |
| `make serve` | lo anterior y un servidor local |
| `make web` | deja en `site/dist/web/` una carpeta lista para subir a cualquier alojamiento estático |
| `make deploy` | lo anterior y lo publica en Cloudflare Pages (pide un `deploy.env`; ver [`site/README.md`](site/README.md)) |
| `make qa` | abre la web en cuatro tamaños de pantalla y falla si hay errores de consola (pide Node y Chrome) |
| `make data` | rehace los datos desde las fuentes (pide Python 3.12 o superior; baja unos 2 GB la primera vez) |
| `make data-check` | lo mismo, y falla si cambia alguna cifra publicada |
| `make help` | la lista completa |

## Cómo está hecho

JavaScript sin framework ni dependencias, sobre un `<canvas>`. Todo acaba en un solo HTML más nueve JSON de datos.

```
site/src/         código de la web (index.html, style.css, map.js, util.js, app.js y ui/*.js)
site/data/        los nueve JSON que lee la web (ya construidos y versionados)
site/build.py     junta src/ en site/dist/index.html y copia los datos
site/qa/          comprobación automática en varias pantallas
work/run.py       el pipeline de datos: todos los pasos, en orden
work/scripts/     descarga y cálculo de los datos, una carpeta por tema
work/out/         resultado intermedio de cada tema (versionado)
work/raw/         descargas en bruto (caché local, fuera de git salvo dos ficheros pequeños)
```

Más detalle en [`site/README.md`](site/README.md) (parámetros del enlace, almacenamiento del navegador) y en
[`work/README.md`](work/README.md) (formato de los datos y cómo rehacerlos).

## Rehacer los datos

No hace falta para trabajar en la web. `make data` crea un entorno en `.venv` con lo que pide `requirements.txt` y
ejecuta `work/run.py`, que baja lo que falte y recalcula los siete temas (territorio, gente, economía, OpenStreetMap,
clima, cultura y el paso que lo junta todo). Lo descargado queda en `work/raw/` y no se vuelve a pedir: para
actualizar una fuente se borra su fichero ahí y se repite.

Dos descargas no las puede repetir cualquiera, así que su resultado (unos 50 KB) va en el repositorio: las respuestas
de Open-Meteo, cuya cuota gratuita diaria no da para todos los puntos, y las normales de insolación de AEMET, que
piden una clave personal. Solo se vuelven a pedir con `python work/run.py --refresh openmeteo` o `--refresh aemet`
(la clave, en un archivo `.env`; hay un `.env.example`).

Los años que hay que revisar cuando sale un dato nuevo (PIB, DIRCE, turismo, paro registrado) están en
`work/scripts/vintage.py`; los textos de la web sacan el año del propio dato.

## Licencias

El código es [MIT](LICENSE). Los datos no: cada uno conserva la licencia de su fuente, y las 38 están listadas en
[`DATA-LICENSES.md`](DATA-LICENSES.md) (también en el Almanaque de la web, con año y uso). Dos que conviene tener
presentes: OpenStreetMap es ODbL 1.0 y E-OBS solo admite uso no comercial con atribución.

Ninguna cifra es inventada: si una fuente falló, el dato se dejó fuera y se dice en las notas del Almanaque.

TAIFAS es un proyecto independiente: no está afiliado a *Civilization* ni a sus propietarios, ni a ninguna de las
instituciones cuyos datos usa.
