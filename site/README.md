# The website (`site/`)

Vanilla JavaScript on a `<canvas>`, no framework and no dependencies. `build.py` inlines `src/` into one HTML file.

```
src/        index.html, style.css, map.js, util.js, app.js and ui/*.js
data/       the nine JSON files the site reads (written by the data pipeline, see ../work/README.md)
build.py    src/ -> dist/index.html (a fragment without <html> or <body>, made to be embedded) and dist/data/
qa/         check.mjs: opens the built site at several sizes and fails on console errors
```

From the repository root: `make build`, `make serve` (http://127.0.0.1:8890/preview.html) and `make qa`.
`dist/preview.html` is the same page with its skeleton, for local use. `make web` (optionally `URL=https://…`) writes
`dist/web/`: a complete `index.html` with the tags link previews read, `data/` and the preview image `og.jpg`; that
folder is what a static host serves. The JSON compress to about a quarter: turn on gzip or brotli where the host does
not do it by itself (Caddy: `encode zstd gzip`; nginx: `gzip on; gzip_types application/json;`). `make qa` needs Node and Google Chrome; it
installs `playwright-core` on first use and leaves the screenshots in `.qa/`.

## Deployment

The public site is <https://taifas.borjagm1.com>, a Cloudflare Pages project (`taifas`, classic Pages, no Functions,
direct upload from this folder: no build on Cloudflare's side). `make deploy` builds `dist/web` and uploads it; it reads
the account, project and address from `deploy.env` (see `deploy.env.example`) and uses your `wrangler` login.

Set up once, for the record: `wrangler pages project create taifas --production-branch main`; then the custom domain,
which `wrangler` has no command for: `POST /accounts/<account>/pages/projects/taifas/domains` with
`{"name": "taifas.borjagm1.com"}`, and a proxied CNAME `taifas` -> `taifas.pages.dev` in the zone. Pages serves HTML
and JSON with brotli by itself.

## Link parameters (`#hash`, read by `applyHash` in `site/src/app.js`)

Never rename or remove one; only add.

| param | value | meaning |
|---|---|---|
| `l=` | lens key | active lens (`l=bares`) |
| `c=` | INE 5-digit code | open city sheet (`c=28079`); excludes `p=` |
| `p=` | province code (2 digits) | open province sheet (`p=44`), only when no city is open |
| `a=` | advisor key | open advisor panel (`a=cunado`) |
| `e=` | `1` | Explorer open |
| `v=` | `x,y,hexPx` | view centre and zoom. **`v=` is in the data's coordinates** (hexes.json metres, Canarias in its original box), whatever the screen does with the inset (in portrait phones the box moves under Andalucía and `v=` is translated back). Left out while the map has not been moved: whoever opens the link gets Spain fitted to their screen |
| `al=` | section | open Almanaque section (`como`, `rendimientos`, `terreno`, `lentes`, `recursos`, `maravillas`, `fuentes`, `avisos`), written and read by the share lane through `A.almanacSection()` / `A.openAlmanac()` |
| `vw=`, `vh=` | pixels | width and height of the sender's free map area when `v=` was written; the receiver scales `hexPx` so the same piece of map fits its own screen. Only travel with `v=` |
| `m=` | INE 5-digit code | municipality pinned on the map without a sheet (`m=28028`), only when neither `c=` nor `p=` is open |
| `k=` | layer keys, comma-separated | map layers switched **off** (`k=caminos,recursos`; keys of `M.layers()`: `recursos`, `maravillas`, `rios`, `fronteras`, `carteles`, `nombres`, `caminos`). Left out while every layer is on |
| `ex=` | `<ds>,<x>,<y>,<logX><logY>,<sort>[,…]` | Explorer state (opens it, like `e=1`): dataset `munis` or `provs`, the two variables, two `0`/`1` flags for the log axes and the sort column (`-key` from the highest). Optional parts after those, in any order: size filter (`1000` or `20000`), rows left out (`x51-52`) and province filter (`p16`, municipalities only). Written by `T.explorer.state()`, read by `T.explorer.show()` |

Unknown or broken values are ignored without error.

## Browser storage (`localStorage`, all keys prefixed `taifas:`)

Per-viewer conveniences only (it can be empty or blocked; the site works without it). Values are JSON unless noted.

| key | written by | value |
|---|---|---|
| `taifas:lens` | ui/lenses.js | last lens key |
| `taifas:explorer` | ui/explorer.js | `{ds, x, y, logX, logY}`: last dataset and axes |
| `taifas:visited` | app.js | `true` after the first visit (no welcome «bando» again) |
| `taifas:topbar` | ui/topbar.js | plain string `"tesoro"` (default) or `"lideres"`: Tesoro del Reino or leaders per yield |
| `taifas:almanac` | ui/help.js | last Almanaque section read (`"como"`, `"fuentes"`...; the keys of `al=`): it reopens there |
