import aliases from '../examples/aliases.json' with { type: 'json' };
import { miniLM } from './encoder.js';
import { ingest, search } from './catalog.js';
import { sqlite } from './storage.js';
import { mappedBatch, osmExtract } from './readers.js';
import { server } from './server.js';

const [cmd, format, source, file, mapping] = process.argv.slice(2);
const readers = { osm: osmExtract, proto: mappedBatch };
const db = sqlite(process.env.PLACES_DB ?? 'places.sqlite');
const encoder = await miniLM();
try {
  if (cmd === 'demo') {
    console.log(
      'Demo records:',
      await ingest('demo', mappedBatch('examples/places.pb', 'examples/places.json'), db, encoder),
    );
  } else if (cmd === 'import' && Object.hasOwn(readers, format) && source && file) {
    const records = readers[format](file, mapping);
    console.log('Records processed:', await ingest(source, records, db, encoder));
  } else if (cmd !== 'serve') {
    throw Error(
      'Usage: npm run import -- proto DATASET file.pb mapping.json | osm DATASET file.osm.pbf',
    );
  }
  if (cmd !== 'import') {
    const port = Number(process.env.PORT ?? 3100);
    const app = server((params) => search(db, encoder, params, aliases));
    app.listen(port, '127.0.0.1', () => console.log('Map: http://127.0.0.1:' + port));
    const stop = () => app.close();
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    await new Promise((resolve, reject) => app.once('close', resolve).once('error', reject));
  }
} finally {
  db.close();
  await encoder.close();
}
