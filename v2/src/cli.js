import { openCatalog } from './engine.js';
import { server } from './server.ts';

const [cmd, ...args] = process.argv.slice(2);
if (!['demo', 'serve', 'import'].includes(cmd)) throw Error('Choose demo, serve or import');
const catalog = await openCatalog({
  databaseURL: process.env.DATABASE_URL,
  path: process.env.PLACES_DB,
  e5Dir: process.env.E5_DIR,
});
try {
  if (cmd === 'import') {
    console.log('Records processed:', await catalog.importFile(...args));
  } else {
    if (cmd === 'demo') {
      console.log(
        'Demo records:',
        await catalog.importFile('proto', 'demo', 'examples/places.pb', 'examples/places.json'),
      );
    }
    const app = server(catalog.search, catalog.tile, catalog.ready);
    console.log(
      'Map:',
      await app.listen({
        port: Number(process.env.PORT ?? 3100),
        host: process.env.HOST ?? '127.0.0.1',
      }),
    );
    await new Promise((resolve) => {
      process.once('SIGINT', resolve);
      process.once('SIGTERM', resolve);
    });
    await app.close();
  }
} finally {
  await catalog.close();
}
