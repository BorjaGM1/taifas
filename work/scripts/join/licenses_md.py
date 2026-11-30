"""Write DATA-LICENSES.md (repository root) from site/data/meta.json, so the list of sources is never typed twice."""
import json, os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
GROUPS = [("territorio", "Territorio"), ("gente", "Gente"), ("economia", "Economía"), ("clima", "Clima"),
          ("osm", "OpenStreetMap"), ("curadas", "Wikidata, Wikipedia y listas hechas a mano")]


def cell(s):
    return str(s or "").replace("|", "\\|").replace("\n", " ").strip()


def main():
    src = json.load(open(os.path.join(ROOT, "site", "data", "meta.json"), encoding="utf-8"))["sources"]
    out = ["# Licencias de los datos", "",
           "El código de este repositorio es MIT (ver `LICENSE`). **Los datos no**: `site/data/`, `work/out/` y los ficheros de",
           "`work/raw/` que van en el repositorio son obras derivadas de las fuentes de abajo, y cada dato conserva la licencia de",
           "la suya. Si reutilizas los datos, la atribución y las condiciones de cada fuente van contigo. Dos que condicionan más",
           "que el resto:", "",
           "- **OpenStreetMap** es ODbL 1.0: atribución a «© OpenStreetMap contributors» y, si publicas una base de datos",
           "  derivada, bajo la misma licencia.",
           "- **E-OBS** solo admite uso no comercial, con atribución.", "",
           "La misma lista, con el año, la fecha de descarga y para qué se usa cada fuente, está en el Almanaque de la web",
           "(«Fuentes») y en `site/data/meta.json` (`sources`). Este fichero lo escribe `work/scripts/join/licenses_md.py`.", ""]
    seen = set()
    for key, title in GROUPS:
        rows = [s for s in src if s.get("group") == key]
        if not rows:
            continue
        seen.update(s["id"] for s in rows)
        out += [f"## {title}", "", "| Fuente | Quién la publica | Licencia |", "|---|---|---|"]
        for s in rows:
            name = cell(s.get("nameEs") or s.get("name"))
            if s.get("url"):
                name = f"[{name}]({s['url']})"
            lic = cell(s.get("licenseEs") or s.get("license")) or "Lista hecha a mano"
            out.append(f"| {name} | {cell(s.get('publisher'))} | {lic} |")
        out.append("")
    assert seen == {s["id"] for s in src}, "a source has a group this file does not list"
    with open(os.path.join(ROOT, "DATA-LICENSES.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(out))
    print("DATA-LICENSES.md:", len(src), "sources")


if __name__ == "__main__":
    main()
