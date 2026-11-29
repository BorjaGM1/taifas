"""Censo anual de población (INE): estudios superiores y población de 16 a 64 años por municipio -> work/out/censo.json.

    ROOT/work/.venv/bin/python -I ROOT/work/scripts/socio/censo.py

Downloads (cached, read as data) to work/raw/socio/censo2021/:
  tabs_463.json      the table list of INE operation 463 (Censo de Población)
  t<id>.csv          the 52 provincial tables «Población de 15 y más años por sexo y nivel de estudios (agrupado)»
                     (provincia, municipio y sección censal; years 2021 onwards)
  t68540_16a64.json  table 68540 through the INE API (Tempus): population 16-64, both sexes, every municipality, last year
Output (work/out/<agent>.json format of work/CONTRACT.md): fields pop15, eduHigherN, eduHigher (muni and prov), pop1664
(muni and prov). Nothing is spread from a province to its municipalities: a municipality without a published figure has
no value.
"""
import json
import os
import sys
import time

import requests

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.abspath(os.path.join(HERE, "..", ".."))
RAW = os.path.join(WORK, "raw", "socio", "censo2021")
OUT = os.path.join(WORK, "out")
UA = {"User-Agent": "taifas-hexmap/0.1 (educational project)"}
EDU_TABLE = "Población de 15 y más años por sexo y nivel de estudios (agrupado)"
API16 = ("https://servicios.ine.es/wstempus/js/ES/DATOS_TABLA/68540?nult=1&tip=M"
         "&tv=18:451&tv=360:283906&tv=771:304582")  # Sexo = Total, Edad = De 16 a 64 años, lugar de nacimiento = Total
os.makedirs(RAW, exist_ok=True)
notes = []


def get(url, fn, check=None):
    p = os.path.join(RAW, fn)
    if os.path.exists(p) and os.path.getsize(p) > 200:
        return p
    for i in range(4):
        try:
            r = requests.get(url, headers=UA, timeout=300)
            if r.status_code == 200 and len(r.content) > 200 and (check is None or check(r.content)):
                with open(p + ".part", "wb") as f:
                    f.write(r.content)
                os.replace(p + ".part", p)
                time.sleep(0.7)
                return p
            print("bad", r.status_code, url, file=sys.stderr)
        except requests.RequestException as e:
            print("err", e, url, file=sys.stderr)
        time.sleep(3 * (i + 1))
    return None


def num(s):
    s = s.strip().strip('"')
    if s in ("", "..", ".", "-"):
        return None
    return float(s.replace(".", "").replace(",", "."))


# ---------- estudios: 52 provincial tables (sección, municipio, provincia) ----------
tabs = json.load(open(get("https://servicios.ine.es/wstempus/js/ES/TABLAS_OPERACION/463", "tabs_463.json"), encoding="utf-8"))
ids = sorted(t["Id"] for t in tabs if t["Nombre"].strip() == EDU_TABLE and t.get("Codigo") == "SECC-MUN-PROV")
edu = {}   # (code, year) -> {"total": n, "sup": n}
eprov = {}
for t in ids:
    p = get(f"https://www.ine.es/jaxiT3/files/t/es/csv_bdsc/{t}.csv", f"t{t}.csv")
    if not p:
        notes.append(f"tabla {t}: descarga fallida")
        continue
    with open(p, encoding="utf-8-sig") as f:
        head = next(f).rstrip("\n").split(";")
        assert head[:3] == ["Provincias", "Municipios", "Secciones"] and head[3] == "Sexo", (t, head)
        for line in f:
            r = line.rstrip("\n").split(";")
            if r[2] or r[3] != "Total" or r[4] not in ("Total", "Educación superior"):
                continue
            v = num(r[6])
            if v is None:
                continue
            k = "total" if r[4] == "Total" else "sup"
            if r[1]:
                edu.setdefault((r[1][:5], int(r[5])), {})[k] = int(v)
            else:
                eprov.setdefault((r[0][:2], int(r[5])), {})[k] = int(v)
EDU_Y = max(y for _, y in edu)
muni, prov = {}, {}
for (c, y), d in edu.items():
    if y == EDU_Y and d.get("total") and "sup" in d:
        muni[c] = {"pop15": d["total"], "eduHigherN": d["sup"], "eduHigher": round(d["sup"] / d["total"] * 100, 1)}
for (pc, y), d in eprov.items():
    if y == EDU_Y and d.get("total") and "sup" in d:
        prov[pc] = {"pop15": d["total"], "eduHigherN": d["sup"], "eduHigher": round(d["sup"] / d["total"] * 100, 1)}
notes.append(f"Estudios {EDU_Y}: {len(ids)} tablas provinciales, {len(muni)} municipios y {len(prov)} provincias con dato")

# ---------- población de 16 a 64 años (tabla 68540, API) ----------
p16 = get(API16, "t68540_16a64.json", check=lambda b: b.lstrip()[:1] == b"[")
P16_Y = None
if p16:
    for s in json.load(open(p16, encoding="utf-8")):
        md = {m["FK_Variable"]: m for m in s.get("MetaData", [])}
        d = (s.get("Data") or [{}])[-1]
        if d.get("Valor") is None or d.get("Secreto"):
            continue
        P16_Y = max(P16_Y or 0, int(d["Anyo"]))
        if 19 in md and len(md[19].get("Codigo", "")) == 5:
            muni.setdefault(md[19]["Codigo"], {})["pop1664"] = int(d["Valor"])
        elif 115 in md and len(md[115].get("Codigo", "")) == 2:
            prov.setdefault(md[115]["Codigo"], {})["pop1664"] = int(d["Valor"])
    notes.append(f"Población de 16 a 64 años a 1 de enero de {P16_Y}: {sum(1 for v in muni.values() if 'pop1664' in v)} municipios")
else:
    notes.append("tabla 68540 (16-64 años): descarga fallida; sin pop1664")

sources = [{"id": "ine_censo", "name": f"Censo anual de población: nivel de estudios ({EDU_Y}) y población de 16 a 64 años ({P16_Y}) por municipio",
            "publisher": "INE", "url": "https://www.ine.es/jaxiT3/Tabla.htm?t=68540",
            "license": "Aviso legal INE (reutilización con cita de la fuente)", "year": EDU_Y,
            "note": f"Operación 463 (Censo de Población, serie anual desde el Censo 2021): {len(ids)} tablas provinciales de nivel de estudios "
                    f"de la población de 15 y más años ({ids[0]}...{ids[-1]}) y tabla 68540 (16 a 64 años)", "curated": False}]
F = lambda label, unit, year, desc: {"label": label, "unit": unit, "level": "muni", "source": "ine_censo", "year": year, "desc": desc}  # noqa: E731
fields = {
    "pop15": F("Población de 15 y más años", "hab", EDU_Y, f"Residentes de 15 años o más a 1 de enero de {EDU_Y} (Censo anual de población)"),
    "eduHigherN": F("Población con estudios superiores", "hab", EDU_Y, f"Residentes de 15 años o más con educación superior terminada (universidad o FP de grado superior), {EDU_Y}"),
    "eduHigher": F("Titulados superiores", "%", EDU_Y, f"Porcentaje de la población de 15 años o más con educación superior terminada, {EDU_Y}"),
    "pop1664": F("Población de 16 a 64 años", "hab", P16_Y, f"Residentes de 16 a 64 años a 1 de enero de {P16_Y} (Censo anual de población)"),
}
for k in fields:
    fields[k]["provAlso"] = True
out = {"name": "censo", "sources": sources, "fields": fields, "muni": dict(sorted(muni.items())), "prov": dict(sorted(prov.items())),
       "ccaa": {}, "points": {}, "notes": notes}
with open(os.path.join(OUT, "censo.json"), "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
print("\n".join(notes))
