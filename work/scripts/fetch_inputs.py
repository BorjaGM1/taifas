"""Download the inputs that the topic scripts read from work/raw but do not fetch themselves.

The first build fetched these with one-off commands; this file is the record of where each one came from.
Everything else in work/raw is downloaded (and cached) by the topic's own scripts: work/run.py runs this first and then every topic.

  python work/scripts/fetch_inputs.py              download what is missing (never overwrites)
  python work/scripts/fetch_inputs.py --check      download to a temp dir and compare with work/raw
  python work/scripts/fetch_inputs.py --only socio economy
  python work/scripts/fetch_inputs.py --refresh economy/cre_82284.csv   replace one file with the live one

--check never writes to work/raw. Files over 30 MB are compared by the size in the HTTP headers, or read through
once and hashed when the server gives none.
A "differs" is not an error: INE, SEPE, EMSC and Wikipedia publish new data at the same URL.
"""
import argparse, hashlib, json, os, sys, tempfile, time
import requests

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import vintage

RAW = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "raw"))
UA = {"User-Agent": "taifas-hexmap/0.1 (educational project)"}
BIG = 30 * 1024 * 1024

INE = "https://www.ine.es/jaxiT3/files/t/es/csv_bdsc/%s.csv"          # one INE table as CSV, always the latest data
NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/%s.geojson"   # branch, not a tag
ATLAS = "https://unpkg.com/es-atlas@0.6.0/es/%s.json"                 # pinned version
ESTAT = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/"
EOBS = "https://knmi-ecad-assets-prd.s3.amazonaws.com/ensembles/data/Grid_0.25deg_reg_ensemble/%s_ens_mean_0.25deg_reg_2011-2024_v31.0e.nc"
EMSC = "https://www.seismicportal.eu/fdsnws/event/1/query?%s&minmag=3&start=1980-01-01&format=text&limit=20000"
SEPE_YEAR = vintage.SEPE_YEAR

# (path under work/raw, url, what reads it)
FILES = [
    ("geo/es_municipalities.json", ATLAS % "municipalities", "geo/s1_grid.py, join"),
    ("geo/es_provinces.json", ATLAS % "provinces", "join"),
    ("geo/es_autonomous_regions.json", ATLAS % "autonomous_regions", "join"),
    ("geo/ne_50m_admin0.geojson", NE % "ne_50m_admin_0_countries", "geo/s1_grid.py"),
    ("geo/ne_10m_rivers.geojson", NE % "ne_10m_rivers_lake_centerlines", "geo/s4_layers.py"),
    ("geo/ne_10m_rivers_europe.geojson", NE % "ne_10m_rivers_europe", "geo/s4_layers.py"),
    ("socio/eurostat_edat_lfse_04.json",
     ESTAT + "edat_lfse_04?format=JSON&lang=EN&isced11=ED5-8&sex=T&age=Y25-64&unit=PC&sinceTimePeriod=2022", "socio/build.py"),
    ("economy/cre_82284.csv", INE % 82284, "economy/build.py (PIB provincial)"),
    ("economy/cre_82285.csv", INE % 82285, "economy/build.py (PIB per cápita)"),
    ("economy/dirce_4721.csv", INE % 4721, "economy/build.py (empresas por municipio)"),
    ("economy/eot_2063.csv", INE % 2063, "economy/build.py (ocupación hotelera)"),
    ("economy/eot_2074.csv", INE % 2074, "economy/build.py"),
    ("economy/eot_2078.csv", INE % 2078, "economy/build.py (puntos turísticos, hoteles)"),
    ("economy/eot_2082.csv", INE % 2082, "economy/build.py (puntos turísticos, apartamentos)"),
    ("economy/rd_eurostat.json", ESTAT + "rd_e_gerdreg?format=JSON&sectperf=TOTAL&unit=PC_GDP&sinceTimePeriod=2019", "economy/build.py"),
    ("economy/paro_%d.csv" % SEPE_YEAR,
     "https://sede.sepe.gob.es/es/portaltrabaja/resources/sede/datos_abiertos/datos/Paro_por_municipios_%d_csv.csv" % SEPE_YEAR,
     "economy/build.py (paro registrado)"),
    ("climate/ne.geojson", NE % "ne_10m_admin_0_countries", "climate/lattice.py"),
    ("climate/emsc_pen.txt", EMSC % "minlat=34.8&maxlat=44.5&minlon=-10.5&maxlon=5", "climate/build_quakes.py"),
    ("climate/emsc_can.txt", EMSC % "minlat=27&maxlat=29.8&minlon=-18.8&maxlon=-13", "climate/build_quakes.py"),
    ("climate/eobs/tx.nc", EOBS % "tx", "climate/eobs_grid.py (needs h5py)"),
    ("climate/eobs/tn.nc", EOBS % "tn", "climate/eobs_grid.py"),
    ("climate/eobs/rr.nc", EOBS % "rr", "climate/eobs_grid.py"),
    ("culture/eswiki_fiti.txt",
     "https://es.wikipedia.org/w/api.php?action=parse&page=Fiesta_de_Inter%C3%A9s_Tur%C3%ADstico_Internacional&prop=wikitext&format=json&redirects=1",
     "culture/parse_fiestas.py (wikitext of the page)"),
    # the two documents the hand-made lists of culture/build.py were copied from: nothing parses them, the join dates the
    # source by them (meta.sources `retrieved`)
    ("culture/eswiki_vinos.txt",
     "https://es.wikipedia.org/w/api.php?action=parse&page=Anexo:Vinos_de_Espa%C3%B1a&prop=wikitext&format=json&redirects=1",
     "join (date of the wine list's source)"),
    ("culture/oapn_visitantes_2025.pdf",
     "https://www.miteco.gob.es/content/dam/miteco/es/parques-nacionales-oapn/red-parques-nacionales/desarrollo-socioeconomico/informes/"
     "Visitantes%20a%20los%20Parques%20Nacionales%20Espa%C3%B1oles.%20A%C3%B1o%202025.pdf",
     "join (date of the national parks' visitors source)"),
]


def unwrap(rel, body):
    """What is stored is not always the response as it comes."""
    if rel in ("culture/eswiki_fiti.txt", "culture/eswiki_vinos.txt"):
        return json.loads(body)["parse"]["wikitext"]["*"].encode("utf-8")
    return body


def get(url, tries=4):
    for i in range(tries):
        try:
            r = requests.get(url, headers=UA, timeout=600)
            if r.status_code == 200 and r.content:
                return r.content
            print("   HTTP", r.status_code, file=sys.stderr)
        except requests.RequestException as e:
            print("   error", e, file=sys.stderr)
        time.sleep(5 * (i + 1))
    return None


def head_size(url):
    try:
        r = requests.head(url, headers=UA, timeout=60, allow_redirects=True)
        return int(r.headers["Content-Length"]) if r.status_code == 200 and "Content-Length" in r.headers else None
    except (requests.RequestException, ValueError):
        return None


def stream_sha(url):
    """Size and hash of a big download without keeping it (for servers that give no Content-Length)."""
    try:
        h, n = hashlib.sha256(), 0
        with requests.get(url, headers=UA, timeout=600, stream=True) as r:
            if r.status_code != 200:
                return None, None
            for chunk in r.iter_content(1 << 20):
                h.update(chunk); n += len(chunk)
        return n, h.hexdigest()[:12]
    except requests.RequestException:
        return None, None


def file_sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()[:12]


def sha(b):
    return hashlib.sha256(b).hexdigest()[:12]


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--check", action="store_true", help="compare the live files with work/raw; writes nothing there")
    ap.add_argument("--only", nargs="+", metavar="TOPIC", help="geo socio economy climate culture")
    ap.add_argument("--refresh", nargs="+", metavar="PATH", default=[], help="paths (as listed) to download again")
    a = ap.parse_args()
    unknown = [p for p in a.refresh if p not in {f[0] for f in FILES}]
    if unknown:
        sys.exit("not in the list: " + ", ".join(unknown))
    failed = 0
    for rel, url, used in FILES:
        if a.only and rel.split("/")[0] not in a.only:
            continue
        path = os.path.join(RAW, rel)
        have = os.path.getsize(path) if os.path.exists(path) else None
        if a.check:
            if have is not None and have > BIG:
                n = head_size(url)
                if n is not None:
                    print(f"{'same size' if n == have else 'differs':12} {rel}  raw {have}  live {n}  (headers only)")
                    continue
                n, h = stream_sha(url)   # no Content-Length: read it through once
                if n is None:
                    print(f"{'UNREACHABLE':12} {rel}  {url}"); failed += 1; continue
                old = file_sha(path)
                print(f"{'identical' if (n, h) == (have, old) else 'differs':12} {rel}  raw {have} {old}  live {n} {h}")
                continue
            body = get(url)
            if body is None:
                print(f"{'UNREACHABLE':12} {rel}  {url}"); failed += 1; continue
            body = unwrap(rel, body)
            if have is None:
                print(f"{'no raw copy':12} {rel}  live {len(body)}")
            else:
                old = open(path, "rb").read()
                print(f"{'identical' if old == body else 'differs':12} {rel}  raw {have} {sha(old)}  live {len(body)} {sha(body)}")
            time.sleep(1)
            continue
        if have and rel not in a.refresh:
            print(f"{'kept':12} {rel}  {have}")
            continue
        print(f"{'fetching':12} {rel}  <- {url}", flush=True)
        body = get(url)
        if body is None:
            print(f"{'FAILED':12} {rel}"); failed += 1; continue
        body = unwrap(rel, body)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path))
        with os.fdopen(fd, "wb") as f:
            f.write(body)
        os.replace(tmp, path)
        print(f"{'written':12} {rel}  {len(body)}  (read by {used})")
        time.sleep(1)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
