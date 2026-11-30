"""Download the INE tables that socio/build.py and the join read (the list is vintage.INE_SOCIO_TABLES). Cached."""
import os, sys, time, requests
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import vintage
RAW = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'raw', 'socio')
UA = {'User-Agent': 'taifas-hexmap/0.1 (educational project)'}
def get(url, fn, tries=4):
    p = os.path.join(RAW, fn)
    if os.path.exists(p) and os.path.getsize(p) > 200:
        return p
    os.makedirs(RAW, exist_ok=True)
    for i in range(tries):
        try:
            r = requests.get(url, headers=UA, timeout=180)
            if r.status_code == 200 and len(r.content) > 200:
                open(p, 'wb').write(r.content); time.sleep(0.7); return p
            print('bad', r.status_code, url, file=sys.stderr)
        except Exception as e:
            print('err', e, url, file=sys.stderr)
        time.sleep(3 * (i + 1))
    return None
def csv(t): return get(f'https://www.ine.es/jaxiT3/files/t/es/csv_bdsc/{t}.csv', f't{t}.csv')
if __name__ == '__main__':
    failed = []
    for t in vintage.INE_SOCIO_TABLES:
        p = csv(t); print(t, p and os.path.getsize(p), flush=True)
        if not p: failed.append(t)
    if failed: sys.exit('INE tables not downloaded: %s' % failed)
