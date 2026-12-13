import GeoJSONVT from 'geojson-vt';
import pbf from 'vt-pbf';
import { InputError } from './filters.ts';

export function tileService(db) {
  return async (z, x, y) => {
    const n = 2 ** z;
    if (![x, y, z].every(Number.isSafeInteger) || z < 0 || z > 18 || x < 0 || y < 0 || x >= n || y >= n)
      throw new InputError('Invalid XYZ tile');
    const lon = (t) => Math.max(-180, Math.min(180, (360 * t) / n - 180));
    const lat = (t) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * t) / n))) * 180) / Math.PI;
    const pad = 64 / 4096;
    const box = [lon(x - pad), lat(y + 1 + pad), lon(x + 1 + pad), lat(y - pad)];
    const rows = await db.tileFeatures(box, 5000);
    // Avoid copying the full business record into the tile.
    const features = rows.map(({ geometry, id, properties }) => ({
      type: 'Feature',
      geometry,
      properties: {
        key: id,
        name: properties.name,
        source: properties.source,
        category: properties.category ?? '',
      },
    }));
    const index = new GeoJSONVT(
      { type: 'FeatureCollection', features },
      { maxZoom: 18, indexMaxZoom: 0, buffer: 64 },
    );
    const tile = index.getTile(z, x, y);
    return tile ? Buffer.from(pbf.fromGeojsonVt({ places: tile }, { version: 2 })) : Buffer.alloc(0);
  };
}
