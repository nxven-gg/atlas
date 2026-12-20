"""Build regional OSM road files. Requires osmium and shapely.
python tools/build-roads.py malaysia-singapore-brunei-261219.osm.pbf
"""
from collections import defaultdict
import gzip
import json
from pathlib import Path
import sys

import osmium
import shapely
from shapely.geometry import shape

out = Path('public/roads-261219')
out.mkdir(exist_ok=True)
country = shape(json.loads(Path('src/navigation/malaysia.geojson').read_text(encoding='utf8')))
shapely.prepare(country)
cells = defaultdict(bytearray)
services = []
places = defaultdict(list)
classes = {
    'motorway': 3, 'trunk': 3, 'primary': 2, 'secondary': 2, 'tertiary': 1,
    'residential': 0, 'unclassified': 0, 'living_street': 0, 'service': 0, 'road': 0,
}


def region(x, y):
    return f'{x // 5}-{y // 5}'


def service(tags):
    if tags.get('amenity') == 'fuel':
        return 'Petrol'
    if tags.get('highway') in ('services', 'rest_area'):
        return 'R&R'
    if tags.get('barrier') == 'toll_booth' or tags.get('highway') == 'toll_gantry':
        return 'Toll'


def add_service(tags, kind, lon, lat):
    if shapely.contains_xy(country, lon, lat):
        name = tags.get('name') or tags.get('brand') or tags.get('operator') or ''
        services.append([round(lon, 5), round(lat, 5), kind, name])


class Roads(osmium.SimpleHandler):
    def node(self, node):
        if not node.tags:
            return
        place = node.tags.get('place')
        kind = service(node.tags)
        if kind:
            add_service(node.tags, kind, node.location.lon, node.location.lat)
        if place in ('city', 'town', 'village') and node.tags.get('name'):
            lon, lat = node.location.lon, node.location.lat
            if shapely.contains_xy(country, lon, lat):
                key = region(int(lon*10), int(lat*10))
                places[key].append((['city', 'town', 'village'].index(place), node.tags['name']))

    def way(self, way):
        tags = way.tags
        road = tags.get('highway', '').removesuffix('_link')
        kind = service(tags)
        if not kind and (road not in classes or tags.get('area') == 'yes' or
                         tags.get('service') in ('parking_aisle', 'driveway')):
            return
        points = [(round(n.lon * 100000), round(n.lat * 100000)) for n in way.nodes if n.location.valid()]
        if len(points) < 2:
            return
        x, y = points[len(points)//2]
        if kind:
            add_service(tags, kind, x/100000, y/100000)
            return
        if not shapely.contains_xy(country, x/100000, y/100000):
            return
        level = int(tags.get('bridge', 'no') != 'no') - int(tags.get('tunnel', 'no') != 'no')
        name = tags.get('ref') or tags.get('name') or ''
        coords = [*points[0]]
        keys = set()
        for (a, b), (c, d) in zip(points, points[1:]):
            if (a, b) == (c, d):
                continue
            coords.extend([c-a, d-b])
            for i in range(min(a,c)//10000, max(a,c)//10000+1):
                for j in range(min(b,d)//10000, max(b,d)//10000+1):
                    keys.add((i, j))
        row = json.dumps([classes[road], level, name, coords], ensure_ascii=False, separators=(',', ':'))
        encoded = (row + '\n').encode()
        for key in keys:
            cells[key].extend(encoded)


Roads().apply_file(sys.argv[1], locations=True, idx='flex_mem')
areas = {}
for (x, y), rows in sorted(cells.items()):
    key = region(x, y)
    names = [name for _, name in sorted(places[key])]
    area = areas.setdefault(key, {'names': names[:15], 'files': {}})
    data = gzip.compress(bytes(rows), compresslevel=6, mtime=0)
    file = f'{x}-{y}'
    (out / (file + '.gz')).write_bytes(data)
    area['files'][file] = len(data)
for name, obj in [('regions', areas), ('services', services)]:
    (out / (name + '.json')).write_text(json.dumps(obj, ensure_ascii=False, separators=(',', ':')), encoding='utf8')
print(len(cells), 'cells', len(areas), 'areas', len(services), 'services')
