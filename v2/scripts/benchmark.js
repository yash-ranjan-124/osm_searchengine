import { openCatalog } from '../src/engine.js';
const catalog = await openCatalog({ path: ':memory:', e5Dir: process.env.E5_DIR });
try {
  const start = performance.now();
  const count = await catalog.importFile(
    'proto',
    'sample',
    'examples/places.pb',
    'examples/places.json',
  );
  const importMs = performance.now() - start;
  const cases = [
    ['fix my bike', '06'],
    ['where can I buy medicine', '01'],
    ['quiet place to work', '05'],
    ['dawai ki dukaan', '01'],
  ];
  for (const mode of ['keyword', 'semantic', 'hybrid']) {
    const times = [];
    let hits = 0;
    for (let i = 0; i < 10; i++)
      for (const [q, id] of cases) {
        const before = performance.now();
        const result = await catalog.search({ q, mode });
        times.push(performance.now() - before);
        if (result.features[0]?.id === 'sample:' + id) hits++;
      }
    times.sort((a, b) => a - b);
    const percentile = (p) => Number(times[Math.ceil(p * times.length) - 1].toFixed(2));
    console.log(
      JSON.stringify({
        model: catalog.model,
        count,
        importMs: Math.round(importMs),
        mode,
        queries: times.length,
        top1: hits / times.length,
        p50Ms: percentile(0.5),
        p95Ms: percentile(0.95),
      }),
    );
  }
} finally {
  await catalog.close();
}
