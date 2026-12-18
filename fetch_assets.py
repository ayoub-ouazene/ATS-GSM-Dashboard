"""Rebuild the vendored Leaflet assets and offline North Africa basemap."""

from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import json
from pathlib import Path
from urllib.request import Request, urlopen

STATIC = Path(__file__).resolve().parent / 'public' / 'static'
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


def regional_relief():
    import numpy as np
    from PIL import Image

    # This z5 Web Mercator rectangle matches the bounds in mapObject().
    elevation = np.zeros((1024, 1280), dtype=np.float32)

    def terrain_tile(pair):
        x, y = pair
        url = f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/5/{x}/{y}.png'
        with Image.open(BytesIO(download(url))) as image:
            rgb = np.asarray(image.convert('RGB'), dtype=np.float32)
        metres = rgb[:, :, 0] * 256 + rgb[:, :, 1] + rgb[:, :, 2] / 256 - 32768
        return (x - 14) * 256, (y - 11) * 256, metres

    tiles = [(x, y) for x in range(14, 19) for y in range(11, 15)]
    with ThreadPoolExecutor(max_workers=6) as pool:
        for col, row, tile in pool.map(terrain_tile, tiles):
            elevation[row:row + 256, col:col + 256] = tile

    dy, dx = np.gradient(elevation)
    light = np.tanh((dy - dx) / 95)
    rgba = np.zeros((*elevation.shape, 4), dtype=np.uint8)
    rgba[:, :, :3] = np.where((light > 0)[:, :, None], [204, 233, 222], [6, 25, 38])
    rgba[:, :, 3] = np.where(elevation > 0, abs(light) * 130, 0)
    Image.fromarray(rgba).save(STATIC / 'terrain.webp', lossless=True)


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
        'TERRAIN-ATTRIBUTION.md': 'https://raw.githubusercontent.com/tilezen/joerd/master/docs/attribution.md',
        'lucide.js': 'https://cdn.jsdelivr.net/npm/lucide@0.468.0/dist/umd/lucide.min.js',
        'LUCIDE-LICENSE.txt': 'https://cdn.jsdelivr.net/npm/lucide@0.468.0/LICENSE',
    }
    with ThreadPoolExecutor(max_workers=6) as pool:
        jobs = {name: pool.submit(download, url) for name, url in files.items()}
        map_job = pool.submit(basemap)
        for name, job in jobs.items():
            (vendor / name).write_bytes(job.result())
        map_job.result()
    regional_relief()
