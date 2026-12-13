import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { dirname, resolve } from 'node:path';
import { osmPbfToJson } from '@osmix/json';
import protobuf from 'protobufjs';

// Only explicitly selected, present fields are copied. Never infer missing coordinates as zero.
function field(row, path) {
  if (!path) return undefined;
  return path
    .split('.')
    .reduce((obj, key) => (obj != null && Object.hasOwn(obj, key) ? obj[key] : undefined), row);
}

export async function* mappedBatch(file, configPath) {
  const cfg = JSON.parse(await readFile(configPath, 'utf8'));
  if ((await stat(file)).size > 16 * 1024 * 1024)
    throw Error('Split custom batches into files under 16 MiB');
  const root = await protobuf.load(resolve(dirname(configPath), cfg.schema));
  const message = root.lookupType(cfg.type);
  const data = message.toObject(message.decode(await readFile(file)), { longs: String, enums: String });
  const rows = cfg.rows ? field(data, cfg.rows) : [data];
  if (!Array.isArray(rows) || !rows.length)
    throw Error('Missing records. Check schema and rows mapping');
  for (const row of rows) {
    const props = {};
    for (const [key, path] of Object.entries(cfg.properties ?? {})) {
      const value = field(row, path);
      if (value !== undefined && !['name', 'source', '__proto__'].includes(key)) props[key] = value;
    }
    const geometry = cfg.geometryJson
      ? JSON.parse(field(row, cfg.geometryJson))
      : { type: 'Point', coordinates: [field(row, cfg.lon), field(row, cfg.lat)] };
    yield { id: field(row, cfg.id), name: field(row, cfg.name), geometry, props };
  }
}

// Small, sorted snapshot extracts only. Ways refer back to node IDs.
export async function* osmExtract(file) {
  const nodes = new Map();
  for await (const row of osmPbfToJson(Readable.toWeb(createReadStream(file)))) {
    if (!('id' in row)) {
      if (row.required_features?.includes('HistoricalInformation'))
        throw Error('Use a snapshot extract');
      continue;
    }
    const tags = row.tags ?? {};
    let id, geometry;
    if ('lon' in row) {
      if (nodes.size >= 250000) throw Error('Clip the extract to 250,000 nodes or fewer');
      nodes.set(row.id, [row.lon, row.lat]);
      id = 'node/' + row.id;
      geometry = { type: 'Point', coordinates: nodes.get(row.id) };
    } else if (row.refs && tags.name) {
      id = 'way/' + row.id;
      const path = row.refs.map((ref) => nodes.get(ref));
      if (path.some((p) => !p)) throw Error('Missing referenced node for ' + id);
      const area =
        row.refs[0] === row.refs.at(-1) &&
        (tags.area === 'yes' ||
          (tags.area !== 'no' && (tags.building || tags.landuse || tags.leisure === 'park')));
      geometry = area
        ? { type: 'Polygon', coordinates: [path] }
        : { type: 'LineString', coordinates: path };
    } else continue;
    if (!tags.name) continue;
    const props = {
      category: tags.amenity ?? tags.shop ?? tags.leisure ?? tags.highway ?? tags.landuse ?? 'Place',
    };
    for (const key of [
      'description',
      'opening_hours',
      'internet_access',
      'addr:street',
      'addr:city',
      'name:en',
      'name:ta',
      'name:hi',
    ]) {
      if (tags[key]) props[key] = tags[key];
    }
    yield { id, name: tags.name, geometry, props };
  }
}
