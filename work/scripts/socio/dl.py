import json, os, sys, time, requests
RAW = os.path.join(os.path.dirname(__file__), '..', '..', 'raw', 'socio')
UA = {'User-Agent': 'taifas-hexmap/0.1 (educational project)'}
def get(url, fn, tries=4):
    p = os.path.join(RAW, fn)
    if os.path.exists(p) and os.path.getsize(p) > 200:
        return p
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
    tabs = json.load(open(os.path.join(RAW, 'tabs_353.json')))
    want = ('Indicadores de renta media y mediana', 'Índice de Gini y Distribución de la renta P80/P20', 'Indicadores demográficos')
    ids = [x['Id'] for x in tabs if x['Nombre'].strip() in want]
    ids += [77117, 67223, 1470, 77157, 77116]
    print(len(ids))
    for t in ids:
        p = csv(t); print(t, p and os.path.getsize(p), flush=True)
