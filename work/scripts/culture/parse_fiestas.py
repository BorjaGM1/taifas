"""Parse es.wikipedia 'Fiesta de Interés Turístico Internacional' WLF rows (data only, no code run)."""
import json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.abspath(os.path.join(HERE, "..", "..", "raw", "culture"))

MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto",
         "septiembre", "octubre", "noviembre", "diciembre"]


def clean(s):
    s = re.sub(r"<ref[^>]*/>", "", s)
    s = re.sub(r"<ref[^>]*>.*?</ref>", "", s, flags=re.S)
    s = re.sub(r"<br\s*/?>", ", ", s)
    s = re.sub(r"</?small>|</?br>", "", s)
    s = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]*)\]\]", r"\1", s)
    s = re.sub(r"\{\{[^}]*\}\}", "", s)
    s = s.replace("·", "").replace("'''", "").replace("''", "")
    return re.sub(r"\s+", " ", s).strip(" ,")


def dms(m):
    parts = m.split("|")
    nums, hemi = [], []
    for p in parts[1:]:
        p = p.strip()
        if p in ("N", "S", "E", "O", "W"):
            hemi.append(p)
            continue
        if "=" in p or not p:
            if len(hemi) == 2:
                break
            continue
        try:
            nums.append(float(p))
        except ValueError:
            pass
    # split nums by hemisphere markers: assume symmetric d m s
    if len(hemi) != 2:
        return None
    k = len(nums) // 2
    la, lo = nums[:k], nums[k:]
    f = lambda a: sum(v / 60 ** i for i, v in enumerate(a))
    lat = f(la) * (-1 if hemi[0] == "S" else 1)
    lon = f(lo) * (-1 if hemi[1] in ("O", "W") else 1)
    return round(lon, 4), round(lat, 4)


def month(fecha):
    f = fecha.lower()
    if "carnaval" in f:
        return "febrero"
    if "semana santa" in f:
        return "marzo/abril"
    if "corpus" in f:
        return "mayo/junio"
    found = [m for m in MESES if m in f]
    if found:
        return found[-1] if f.strip().startswith("del") and len(found) > 1 and False else found[0]
    if "cuaresma" in f:
        return "marzo"
    if "pascua" in f:
        return "marzo/abril"
    return None


def parse():
    t = open(os.path.join(RAW, "eswiki_fiti.txt")).read()
    rows = re.split(r"\{\{fila WLF", t)[1:]
    out = []
    for r in rows:
        d = {}
        for m in re.finditer(r"^\s*\|\s*([\w\-]+)\s*=\s*(.*?)(?=^\s*\|\s*[\w\-]+\s*=|^\}\})", r, flags=re.M | re.S):
            d[m.group(1)] = m.group(2).strip()
        name = clean(d.get("nombre", ""))
        lugar = clean(d.get("lugar", ""))
        fecha = clean(d.get("fecha_celebración", ""))
        decl = re.match(r"\s*(\d{4})", d.get("fecha_declaración", ""))
        coords = re.findall(r"\{\{coord\|([^}]*)\}\}", d.get("coord", ""))
        c = dms("x|" + coords[0]) if coords else None
        out.append({"name": name, "town": lugar, "fecha": fecha, "month": month(fecha),
                    "declared": int(decl.group(1)) if decl else None, "coord": c,
                    "wd": d.get("wikidata", "").strip() or None, "ncoords": len(coords)})
    return out


if __name__ == "__main__":
    res = parse()
    print(len(res))
    for x in res:
        print(x)
