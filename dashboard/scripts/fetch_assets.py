"""Rebuild the vendored Leaflet assets and offline North Africa basemap."""

from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
from urllib.request import Request, urlopen

STATIC = Path(__file__).resolve().parents[1] / 'public' / 'static'
LEAFLET = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/'
EARTH = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/'
FONTS = 'https://cdn.jsdelivr.net/npm/@fontsource-variable/'
TYPEFACES = {'newsreader': '5.3.1', 'manrope': '5.3.2', 'geist-mono': '5.3.1'}


def font_assets():
    assets = {}
    for family, version in TYPEFACES.items():
        base = f'{FONTS}{family}@{version}/'
        assets[f'{family}.woff2'] = base + f'files/{family}-latin-wght-normal.woff2'
        assets[f'{family.upper()}-LICENSE.txt'] = base + 'LICENSE'
    return assets


def download(url):
    with urlopen(Request(url, headers={'User-Agent': 'HAICK GSM dashboard asset builder'}), timeout=60) as response:
        return response.read()


def basemap():
    countries = json.loads(download(EARTH + 'ne_50m_admin_0_countries.geojson'))
    places = json.loads(download(EARTH + 'ne_50m_populated_places_simple.geojson'))
    borders = {'type': 'FeatureCollection', 'features': []}
    include = {
        'DZA', 'MAR', 'TUN', 'LBY', 'MRT', 'MLI', 'NER', 'ESH',
        'EGY', 'TCD', 'SDN', 'NGA', 'BEN', 'BFA', 'SEN', 'GMB', 'GIN', 'GNB',
        'ESP', 'PRT', 'FRA', 'ITA', 'GIB', 'MLT', 'AND', 'GRC', 'ALB', 'HRV',
    }
    for feature in countries['features']:
        props = feature['properties']
        if props['ADM0_A3'] in include or props['SOV_A3'] in include:
            feature['properties'] = {'name': props['ADMIN']}
            borders['features'].append(feature)
    labels = []
    for entry in places['features']:
        lon, lat = entry['geometry']['coordinates']
        p = {key.lower(): value for key, value in entry['properties'].items()}
        if 17 <= lat <= 43 and -17 <= lon <= 22:
            labels.append({'lat': round(lat, 4), 'lon': round(lon, 4), 'name': p.get('nameascii') or p['name'],
                           'rank': p['scalerank'], 'population': p['pop_max']})
    (STATIC / 'basemap.json').write_text(json.dumps({'countries': borders, 'places': labels}, separators=(',', ':')), encoding='utf-8')


if __name__ == '__main__':
    vendor = STATIC / 'vendor'
    vendor.mkdir(parents=True, exist_ok=True)
    files = {
        'leaflet.js': LEAFLET + 'dist/leaflet.js', 'leaflet.css': LEAFLET + 'dist/leaflet.css',
        'LEAFLET-LICENSE.txt': LEAFLET + 'LICENSE',
        **font_assets(),
        'lucide.js': 'https://cdn.jsdelivr.net/npm/lucide@0.468.0/dist/umd/lucide.min.js',
        'LUCIDE-LICENSE.txt': 'https://cdn.jsdelivr.net/npm/lucide@0.468.0/LICENSE',
    }
    with ThreadPoolExecutor(max_workers=6) as pool:
        jobs = {name: pool.submit(download, url) for name, url in files.items()}
        map_job = pool.submit(basemap)
        for name, job in jobs.items():
            (vendor / name).write_bytes(job.result())
        map_job.result()
