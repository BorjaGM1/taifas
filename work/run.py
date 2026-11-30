#!/usr/bin/env python3
"""Rebuild the data of TAIFAS: every step of the pipeline, in order, from the downloads to site/data.

    python work/run.py                 everything (downloads only what is not cached in work/raw)
    python work/run.py geo socio       only those topics (the join is not run unless asked for)
    python work/run.py --from climate  that topic and the ones after it
    python work/run.py --list          the steps, without running anything
    python work/run.py --refresh openmeteo aemet     also run the steps that are skipped by default (see below)

Use the Python that has work/../requirements.txt installed (`make data` does it for you).

Two downloads cannot be repeated by anyone at any time, so their small results are kept in git under work/raw and
their steps only run with --refresh:
  openmeteo  the free Open-Meteo archive has a daily quota that the full lattice does not fit in
  aemet      AEMET OpenData needs a personal key (AEMET_API_KEY in .env, see .env.example)
Everything else is cached per file in work/raw (not in git): delete a cached file to download it again.

A rebuild with no new source data leaves `git status` clean: the join keeps the previous `built` date when nothing
else changed.
"""
import argparse, json, os, subprocess, sys, time

WORK = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(WORK)
SITE_DATA = os.path.join(ROOT, "site", "data")

# (topic, step name, script under work/scripts + arguments, options)
#   refresh: only runs with --refresh <key>      env: extra environment      cwd: "root" to run from the repository root
STEPS = [
    ("inputs", "fetch_inputs", ["fetch_inputs.py"], {}),
    ("geo", "grid", ["geo/s1_grid.py"], {}),
    ("geo", "elevation", ["geo/s2_elev.py"], {}),
    ("geo", "land_cover", ["geo/s3_clc.py"], {}),
    ("geo", "layers", ["geo/s4_layers.py"], {}),
    ("geo", "write", ["geo/s5_write.py"], {}),
    ("geo", "ways", ["geo/ways.py"], {}),
    ("socio", "download", ["socio/dl.py"], {}),
    ("socio", "build", ["socio/build.py"], {}),
    ("socio", "census", ["socio/censo.py"], {}),
    ("economy", "eurostat", ["economy/probe.py", "raw/economy", "scripts/economy"], {}),
    ("economy", "build", ["economy/build.py", "."], {}),
    ("osm", "fetch", ["osm/fetch.py"], {}),
    ("osm", "build", ["osm/build.py"], {}),
    ("climate", "lattice", ["climate/lattice.py"], {}),
    ("climate", "openmeteo", ["climate/fetch_climate.py", "2015-01-01", "2024-12-31", "10"], {"refresh": "openmeteo"}),
    ("climate", "lattice2", ["climate/lattice2.py"], {"refresh": "openmeteo"}),
    ("climate", "openmeteo2", ["climate/fetch_climate.py", "2015-01-01", "2024-12-31", "10"],
     {"refresh": "openmeteo", "env": {"LATTICE": "lattice2.json"}}),
    ("climate", "eobs", ["climate/eobs_grid.py"], {}),
    ("climate", "nasa_power", ["climate/fetch_power.py"], {}),
    ("climate", "quakes_fetch", ["climate/fetch_quakes.py"], {}),
    ("climate", "quakes", ["climate/build_quakes.py"], {}),
    ("climate", "fires", ["climate/fetch_fires.py"], {}),
    ("climate", "assemble", ["climate/assemble.py"], {}),
    ("climate", "aemet", ["climate/fetch_aemet_sun.py"], {"refresh": "aemet"}),
    ("climate", "sun_pattern", ["climate/fetch_power_sun.py"], {}),
    ("climate", "sun", ["climate/calibrate_sun.py"], {}),
    ("culture", "build", ["culture/build.py"], {}),
    ("join", "build", ["join/build_site_data.py"], {}),
    ("join", "thousands_dot", ["join/patch_site_data.py", "site/data"], {"cwd": "root"}),
    ("join", "data_licenses", ["join/licenses_md.py"], {}),
]
TOPICS = list(dict.fromkeys(s[0] for s in STEPS))
REFRESH = sorted({s[3]["refresh"] for s in STEPS if "refresh" in s[3]})


def site_snapshot():
    out = {}
    for f in sorted(os.listdir(SITE_DATA)) if os.path.isdir(SITE_DATA) else []:
        if f.endswith(".json"):
            out[f] = open(os.path.join(SITE_DATA, f), encoding="utf-8").read()
    return out


def keep_built(before):
    """If the join wrote the same data as before, put the previous `built` back so the rebuild changes no file."""
    if "meta.json" not in before:
        return
    after = site_snapshot()
    if set(after) != set(before) or any(after[f] != before[f] for f in after if f != "meta.json"):
        return
    old, new = json.loads(before["meta.json"]), json.loads(after["meta.json"])
    if {k: v for k, v in old.items() if k != "built"} == {k: v for k, v in new.items() if k != "built"}:
        with open(os.path.join(SITE_DATA, "meta.json"), "w", encoding="utf-8") as f:
            f.write(before["meta.json"])
        print("   same data as before: `built` stays at", old.get("built"))


def main():
    ap = argparse.ArgumentParser(description="Rebuild the data of TAIFAS (see the top of this file).")
    ap.add_argument("topics", nargs="*", metavar="TOPIC", help="only these topics: " + " ".join(TOPICS))
    ap.add_argument("--from", dest="start", metavar="TOPIC", help="this topic and the ones after it")
    ap.add_argument("--refresh", nargs="+", default=[], metavar="KEY", help="also run the steps skipped by default: " + " ".join(REFRESH))
    ap.add_argument("--list", action="store_true", help="print the steps and exit")
    ap.add_argument("--no-url-check", action="store_true", help="the join does not ask every source url (works offline)")
    a = ap.parse_args()
    bad = [t for t in a.topics + ([a.start] if a.start else []) if t not in TOPICS] + [k for k in a.refresh if k not in REFRESH]
    if bad:
        ap.error("unknown: " + ", ".join(bad))
    want = set(a.topics) if a.topics else set(TOPICS[TOPICS.index(a.start):] if a.start else TOPICS)
    before = site_snapshot() if "join" in want and not a.list else None
    t_all = time.time()
    for topic, name, cmd, opt in STEPS:
        label = f"{topic}/{name}"
        if topic not in want:
            continue
        skipped = "refresh" in opt and opt["refresh"] not in a.refresh
        if a.list:
            print(f"{label:22} {'(only with --refresh ' + opt['refresh'] + ')  ' if 'refresh' in opt else ''}scripts/{' '.join(cmd)}")
            continue
        if skipped:
            print(f"-- {label}: skipped (only with --refresh {opt['refresh']})")
            continue
        argv = [sys.executable, "-I", os.path.join(WORK, "scripts", cmd[0])] + cmd[1:]
        if label == "join/build" and a.no_url_check:
            argv.append("--no-url-check")
        print(f"-> {label}", flush=True)
        t0 = time.time()
        r = subprocess.run(argv, cwd=ROOT if opt.get("cwd") == "root" else WORK, env={**os.environ, **opt.get("env", {})},
                           stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        if r.returncode:
            print(r.stdout[-4000:])
            sys.exit(f"FAILED {label} (exit {r.returncode}). Nothing after it was run.")
        print(f"   ok, {time.time() - t0:.0f} s")
    if before is not None:
        keep_built(before)
    if not a.list:
        print(f"done in {time.time() - t_all:.0f} s")


if __name__ == "__main__":
    main()
