"""Build the TAIFAS site into site/dist.

- Inlines src/style.css and every <script src="*.js"> from src/index.html into dist/index.html,
  in the order index.html lists them. Paths are relative to src/ and may have subfolders:
  src/util.js and src/map.js (core), src/ui/*.js (one file per UI component), src/app.js
  (entry point and glue, last). The result is a page *fragment* (no <!doctype>/<html>/<head>/<body>)
  because the hosting sandbox wraps it in its own skeleton.
- Copies the data folder (site/data by default, or --data DIR) to dist/data.
- --preview also writes dist/preview.html: the same page wrapped in a standard HTML5 skeleton,
  only for local testing with `python3 -m http.server` (do not publish it).

Usage:  python -I site/build.py [--data DIR] [--preview] [--out DIR]
"""
import argparse
import os
import re
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "src")
DIST = os.path.join(HERE, "dist")
FORBIDDEN = re.compile(r"<!doctype|<html[\s>]|<head[\s>]|<body[\s>]|</html>|</head>|</body>", re.I)


def read(p):
    with open(p, encoding="utf-8") as f:
        return f.read()


def js_ascii(code):
    """Escape non-ASCII as \\uXXXX so the inlined scripts survive any page charset."""
    out = []
    for ch in code:
        o = ord(ch)
        if o < 128:
            out.append(ch)
        elif o <= 0xFFFF:
            out.append("\\u%04x" % o)
        else:
            o -= 0x10000
            out.append("\\u%04x\\u%04x" % (0xD800 + (o >> 10), 0xDC00 + (o & 0x3FF)))
    return "".join(out)


def html_ascii(markup):
    """Non-ASCII text in markup -> numeric character references."""
    return "".join(ch if ord(ch) < 128 else "&#x%x;" % ord(ch) for ch in markup)


def build_html():
    html = html_ascii(read(os.path.join(SRC, "index.html")))

    def css(m):
        href = m.group(1)
        if href.startswith("http"):
            return m.group(0)
        css_text = read(os.path.join(SRC, href))
        css_text = "".join(ch if ord(ch) < 128 else "\\%x " % ord(ch) for ch in css_text)
        return "<style>\n" + css_text + "\n</style>"

    html = re.sub(r'<link rel="stylesheet" href="([^"]+)">', css, html)

    def js(m):
        src = m.group(1)
        if src.startswith("http"):
            return m.group(0)
        code = js_ascii(read(os.path.join(SRC, src)))
        code = code.replace("</script", "<\\/script")
        return f"<script>\n/* {src} */\n{code}\n</script>"

    html = re.sub(r'<script src="([^"]+)"></script>', js, html)
    if FORBIDDEN.search(html):
        raise SystemExit("build: output contains doctype/html/head/body tags: " + FORBIDDEN.search(html).group(0))
    if not html.lstrip().startswith("<title>"):
        raise SystemExit("build: output must start with <title>")
    return html


HEAD_TAG = re.compile(r"\s*(<title>.*?</title>|<meta\b[^>]*>|<link\b[^>]*>|<style>.*?</style>)", re.S)


def web_page(html, url=None, image=None):
    """A complete page for ordinary hosting. The fragment starts with its <title>, <meta>, <link> and <style>:
    they move to <head>, with the tags that link previews read; the rest is the <body>."""
    head, pos = [], 0
    while True:
        m = HEAD_TAG.match(html, pos)
        if not m:
            break
        head.append(m.group(1)); pos = m.end()
    title = re.search(r"<title>(.*?)</title>", html, re.S).group(1)
    desc = re.search(r'<meta name="description" content="([^"]*)"', html).group(1)
    og = ['<meta property="og:type" content="website">', '<meta property="og:locale" content="es_ES">',
          f'<meta property="og:title" content="{title}">', f'<meta property="og:description" content="{desc}">']
    if url:
        url = url.rstrip("/")
        og += [f'<link rel="canonical" href="{url}/">', f'<meta property="og:url" content="{url}/">']
        if image:
            og += [f'<meta property="og:image" content="{url}/{image}">', '<meta property="og:image:width" content="1200">',
                   '<meta property="og:image:height" content="630">', '<meta name="twitter:card" content="summary_large_image">']
    return ('<!doctype html>\n<html lang="es">\n<head>\n<meta charset="utf-8">\n'
            '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
            + "\n".join(head[:2] + og + head[2:]) + "\n</head>\n<body>" + html[pos:] + "\n</body>\n</html>\n")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--web", metavar="DIR", help="also write DIR/index.html (a complete page), DIR/data/ and the preview image: a folder to upload to any static hosting")
    ap.add_argument("--url", help="with --web: the public address (https://...), for the canonical link and the preview image of shared links")
    ap.add_argument("--data", help="explicit data folder")
    ap.add_argument("--preview", action="store_true", help="also write dist/preview.html (full HTML skeleton) for local testing")
    ap.add_argument("--out", help="output folder (default site/dist); lets parallel testers build separately")
    a = ap.parse_args()
    DIST = os.path.abspath(a.out) if a.out else globals()["DIST"]
    data_dir = a.data or os.path.join(HERE, "data")
    if not os.path.isdir(data_dir):
        raise SystemExit(f"build: data folder not found: {data_dir}")
    os.makedirs(DIST, exist_ok=True)
    html = build_html()
    with open(os.path.join(DIST, "index.html"), "w", encoding="utf-8") as f:
        f.write(html)
    prev = os.path.join(DIST, "preview.html")
    if a.preview:
        with open(prev, "w", encoding="utf-8") as f:
            f.write('<!doctype html>\n<html lang="es">\n<head>\n<meta charset="utf-8">\n'
                    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
                    '</head>\n<body>\n' + html + "\n</body>\n</html>\n")
    elif os.path.exists(prev):
        os.remove(prev)
    out_data = os.path.join(DIST, "data")
    if os.path.isdir(out_data):
        shutil.rmtree(out_data)
    shutil.copytree(data_dir, out_data, ignore=shutil.ignore_patterns("*.md", ".*"))
    if a.web:
        web = os.path.abspath(a.web)
        if os.path.isdir(web):
            shutil.rmtree(web)
        shutil.copytree(out_data, os.path.join(web, "data"))
        og = os.path.join(HERE, "og.jpg")
        if os.path.exists(og):
            shutil.copy(og, os.path.join(web, "og.jpg"))
        with open(os.path.join(web, "index.html"), "w", encoding="utf-8") as f:
            f.write(web_page(html, a.url, "og.jpg" if os.path.exists(og) else None))
        print(f"{os.path.relpath(web, os.path.dirname(HERE))}/: index.html + data/, ready to upload" + ("" if a.url else " (no --url: no preview image in shared links)"))
    files = sorted(os.listdir(out_data))
    total = sum(os.path.getsize(os.path.join(out_data, f)) for f in files)
    print(f"dist/index.html: {len(html) / 1024:.0f} KB")
    print(f"dist/data <- {os.path.relpath(data_dir, HERE)}: {len(files)} files, {total / 1e6:.2f} MB")
    expected = ["hexes.json", "geo.json", "cities.json", "wonders.json", "lenses.json", "advisors.json",
                "explorer_munis.json", "explorer_provs.json", "meta.json"]
    missing = [e for e in expected if e not in files]
    if missing:
        print("WARNING missing data files:", ", ".join(missing), file=sys.stderr)


if __name__ == "__main__":
    main()
