"""Post-process site/data JSON after build_site_data.py:
    python3 work/scripts/join/patch_site_data.py site/data
Idempotent: safe to run twice. Province links on advisor items, the Cuñado unlinking, the wonder stat/rule
split and the other text fixes that used to live here are now done by the generator itself; what is left is
the 4-digit thousands dot ("2509 bares" -> "2.509 bares") in user-facing texts."""
import json
import re
import sys

D = sys.argv[1]


def load(n):
    with open(f"{D}/{n}", encoding="utf-8") as f:
        return json.load(f)


def save(n, o):
    with open(f"{D}/{n}", "w", encoding="utf-8") as f:
        json.dump(o, f, ensure_ascii=False, separators=(",", ":"))


# 4-digit counts get a thousands dot like U.fmt ("2509 bares" -> "2.509 bares"); years are left alone
# (a year is followed by punctuation/end, or preceded by "desde"/"en").
NUM4 = re.compile(r"(?<![\d.,/\w-])(\d)(\d{3})(?= [a-záéíóúñ%€²]|\s?(?:mm|km|m)\b)")


def dot4(s):
    def rep(m):
        before = s[max(0, m.start() - 6):m.start()]
        if re.search(r"(desde|en) $", before):
            return m.group(0)
        return m.group(1) + "." + m.group(2)
    return NUM4.sub(rep, s)


changes = []

# ---------------------------------------------------------------- advisors
adv = load("advisors.json")
for a in adv:
    for it in a["items"]:
        t = it["text"]
        t2 = dot4(t)
        if t2 != t:
            it["text"] = t2
            changes.append(f"text: {t2[:70]}")
save("advisors.json", adv)

# ---------------------------------------------------------------- cities
cities = load("cities.json")
for c in cities:
    for d in c.get("districts") or []:
        r = d.get("reason") or ""
        r2 = dot4(r)
        if r2 != r:
            d["reason"] = r2
            changes.append(f"district {c['name']}: {r2[:60]}")
    for key in ("epithet", "citizensNote"):
        v = c.get(key)
        if isinstance(v, str) and dot4(v) != v:
            c[key] = dot4(v)
            changes.append(f"{key} {c['name']}")
    if c.get("fun"):
        fun2 = [dot4(f) for f in c["fun"]]
        if fun2 != c["fun"]:
            c["fun"] = fun2
            changes.append(f"fun {c['name']}")
save("cities.json", cities)

# ---------------------------------------------------------------- wonders
wonders = load("wonders.json")
for w in wonders:
    for key in ("stat", "rule"):
        v = w.get(key)
        if isinstance(v, str) and dot4(v) != v:
            w[key] = dot4(v)
            changes.append(f"wonder {key} {w['name'][:30]}")
save("wonders.json", wonders)

print(len(changes), "changes")
for c in changes[:40]:
    print(" ", c)
