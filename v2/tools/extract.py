"""Turn a complete, sorted OSM snapshot into named GeoJSON records on stdout."""
import json
import sys
import tempfile
from pathlib import Path

import osmium

factory = osmium.geom.GeoJSONFactory()


def is_area(tags):
    return tags.get('area') == 'yes' or (
            tags.get('area') != 'no' and any(k in tags for k in
                ('building', 'landuse', 'leisure', 'amenity', 'shop', 'natural')))


def record(entity):
    tags = entity.tags
    name = tags.get('name') or tags.get('name:en')
    if not name:
        return
    if entity.is_node():
        key = f'node/{entity.id}'
        geometry = factory.create_point(entity)
    elif entity.is_way():
        if entity.is_closed() and is_area(tags):
            return
        key = f'way/{entity.id}'
        geometry = factory.create_linestring(entity)
    elif entity.is_area():
        if entity.from_way():
            if not is_area(tags):
                return
        key = ('way/' if entity.from_way() else 'relation/') + str(entity.orig_id())
        geometry = factory.create_multipolygon(entity)
    else:
        return
    props = {k: tags[k] for k in ('name:ta', 'name:hi', 'name:en', 'addr:street',
             'addr:city', 'description', 'opening_hours', 'internet_access') if k in tags}
    props['category'] = next((tags[k] for k in ('amenity', 'shop', 'leisure', 'highway',
                              'landuse', 'building', 'natural') if k in tags), 'Place')
    print(json.dumps(dict(id=key, name=name, geometry=json.loads(geometry), props=props)))


with tempfile.TemporaryDirectory() as directory:
    index = 'sparse_file_array,' + str(Path(directory) / 'nodes.idx')
    stream = osmium.FileProcessor(sys.argv[1]).with_locations(index).with_areas()
    for item in stream:
        record(item)
