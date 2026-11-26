import json, os, sys, time, requests, itertools
RAW = '.'
UA = {'User-Agent': 'taifas-hexmap/0.1 (educational project)'}
def fetch(ds, params, fn):
    p = os.path.join(RAW, fn)
    if os.path.exists(p) and os.path.getsize(p) > 1000:
        return json.load(open(p))
    url = f"https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/{ds}"
    for i in range(4):
        r = requests.get(url, params=params, headers=UA, timeout=180)
        if r.ok: break
        time.sleep(3*(i+1))
    r.raise_for_status()
    open(p, 'wb').write(r.content)
    return r.json()
def tidy(js):
    ids = js['id']; sizes = js['size']
    dims = []
    for d in ids:
        idx = js['dimension'][d]['category']['index']
        inv = sorted(idx, key=lambda k: idx[k])
        dims.append(inv)
    out = []
    vals = js['value']
    strides = [1]*len(sizes)
    for i in range(len(sizes)-2, -1, -1): strides[i] = strides[i+1]*sizes[i+1]
    for k, v in vals.items():
        k = int(k); rec = {}
        for i, d in enumerate(ids):
            rec[d] = dims[i][(k//strides[i]) % sizes[i]]
        rec['value'] = v
        out.append(rec)
    return out
