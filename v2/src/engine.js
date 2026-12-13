import aliases from '../examples/aliases.json' with { type: 'json' };
import { miniLM, multilingual } from './encoder.js';
import { ingest, search } from './catalog.ts';
import { postgres } from './postgres.ts';
import { sqlite } from './storage.js';
import { mappedBatch, osmExtract } from './readers.js';
import { largeOsm, changes, ingestChunks } from './streams.js';
import { tileService } from './tiles.js';

const readers = { osm: osmExtract, proto: mappedBatch, 'osm-large': largeOsm, changes };

export async function openCatalog({
  databaseURL,
  path = 'places.sqlite',
  e5Dir,
  dictionary = aliases,
} = {}) {
  const encoder = e5Dir ? await multilingual(e5Dir) : await miniLM();
  let db;
  try {
    db = databaseURL ? postgres(databaseURL) : sqlite(path);
  } catch (error) {
    await encoder.close();
    throw error;
  }
  return {
    model: encoder.version,
    async importFile(format, source, file, mapping) {
      if (!Object.hasOwn(readers, format) || !source || !file || (format === 'proto' && !mapping))
        throw Error('Expected <proto|osm|osm-large|changes> DATASET FILE [mapping.json for proto]');
      const records = readers[format](file, mapping);
      const load = ['changes', 'osm-large'].includes(format) ? ingestChunks : ingest;
      return load(source, records, db, encoder);
    },
    search: (params) => search(db, encoder, new URLSearchParams(params), dictionary),
    tile: tileService(db),
    ready: () => db.ready(),
    async close() {
      try {
        await db.close();
      } finally {
        await encoder.close();
      }
    },
  };
}
