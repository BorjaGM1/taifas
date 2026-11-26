import sys, json
sys.path.insert(0, sys.argv[2])
import eurostat as E
raw = sys.argv[1]
E.RAW = raw
for ds, params, fn in [
  ('nama_10r_3gdp', {'format':'JSON','lang':'EN','sinceTimePeriod':'2019'}, 'gdp_all.json'),
  ('nama_10r_3gva', {'format':'JSON','lang':'EN','sinceTimePeriod':'2019','unit':'CP_MEUR'}, 'gva.json'),
  ('nama_10r_3empers', {'format':'JSON','lang':'EN','sinceTimePeriod':'2019'}, 'emp.json'),
  ('nama_10r_3popgdp', {'format':'JSON','lang':'EN','sinceTimePeriod':'2019'}, 'popgdp.json'),
]:
    try:
        js = E.fetch(ds, params, fn)
        rows = [r for r in E.tidy(js) if r['geo'].startswith('ES')]
        keys = {d: sorted(set(r[d] for r in rows)) for d in js['id'] if d not in ('geo',)}
        print(ds, len(rows), {k:(v if len(v)<30 else v[:30]) for k,v in keys.items()})
    except Exception as e:
        print(ds, 'FAIL', e)
