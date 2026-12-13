import { eligible, filters, InputError } from './filters.ts';
import type { Feature, Encoder, Writer, Reader, Collection } from './contracts.ts';
type Change = Entry | { op: 'delete'; id: string | number };
type Entry = {
  op?: 'upsert';
  id: string | number;
  name: string;
  props?: Record<string, unknown>;
  geometry: Feature['geometry'];
};
const position = (p: unknown) =>
  Array.isArray(p) &&
  p.length === 2 &&
  p.every(Number.isFinite) &&
  Math.abs(p[0]) <= 180 &&
  Math.abs(p[1]) <= 90;
function validGeometry({ type, coordinates: c }: Feature['geometry']): boolean {
  if (type === 'Point') return position(c);
  if (!Array.isArray(c)) return false;
  if (type === 'MultiPolygon')
    return c.length > 0 && c.every((coordinates) => validGeometry({ type: 'Polygon', coordinates }));
  if (type === 'LineString') return c.length >= 2 && c.every(position);
  return (
    type === 'Polygon' &&
    c.length > 0 &&
    c.every(
      (r) =>
        Array.isArray(r) &&
        r.length >= 4 &&
        r.every(position) &&
        r[0].every((x: number, i: number) => x === r.at(-1)[i]),
    )
  );
}

export function normalize(source: string, { id, name, props = {}, geometry }: Entry): Feature {
  if (!(typeof id === 'string' || Number.isSafeInteger(id)) || !String(id).trim())
    throw Error('Missing or invalid ID');
  if (typeof name !== 'string' || !name.trim()) throw Error('Missing name for ' + id);
  if (!geometry || !validGeometry(geometry)) throw Error('Invalid geometry for ' + id);
  return {
    type: 'Feature',
    id: source + ':' + String(id).trim(),
    geometry,
    properties: { ...props, name: name.trim(), source },
  };
}

export async function ingest(
  source: string,
  records: AsyncIterable<Change> | Iterable<Change>,
  writer: Writer,
  encoder: Encoder,
) {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(source)) throw Error('Invalid dataset name');
  return writer.transaction(async (put, remove, unchanged) => {
    let count = 0;
    for await (const record of records) {
      if (record.op === 'delete') {
        if (
          !(typeof record.id === 'string' || Number.isSafeInteger(record.id)) ||
          !String(record.id).trim()
        )
          throw Error('Invalid delete id');
        await remove(source + ':' + String(record.id).trim());
        count++;
        continue;
      }
      const feature = normalize(source, record);
      const { source: ignored, name, ...attributes } = feature.properties;
      const text = [
        name,
        ...Object.values(attributes).map((v) => (typeof v === 'object' ? JSON.stringify(v) : v)),
      ].join(' ');
      if (!(await unchanged(feature.id, text, encoder.version, feature)))
        await put(feature, text, await encoder.encode(text), encoder.version);
      count++;
    }
    if (!count) throw Error('No supported features');
    return count;
  });
}

const tokens = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
export { InputError };

// Literal token matches only. The semantic mode always runs on the raw query.
function expand(q: string, aliases: Record<string, string>) {
  let text = ' ' + tokens(q).join(' ') + ' ';
  for (const [phrase, translation] of Object.entries(aliases).sort(([a], [b]) => b.length - a.length)) {
    text = text.replaceAll(' ' + phrase + ' ', () => ' ' + translation + ' ');
  }
  return text.trim() || q;
}

export async function search(
  reader: Reader,
  encoder: Encoder,
  params: URLSearchParams,
  aliases: Record<string, string> = {},
): Promise<Collection> {
  const q = (params.get('q') ?? '').trim(),
    mode = params.get('mode') ?? 'hybrid';
  const limit = Number(params.get('limit') ?? 30);
  if (
    !['keyword', 'semantic', 'hybrid'].includes(mode) ||
    q.length > 256 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 200
  )
    throw new InputError('Invalid query, mode or limit');
  const bounds = params.get('bbox')?.split(',');
  if (
    bounds &&
    (bounds.length !== 4 ||
      bounds.some((n) => !n.trim()) ||
      !position(bounds.slice(0, 2).map(Number)) ||
      !position(bounds.slice(2).map(Number)) ||
      +bounds[0] > +bounds[2] ||
      +bounds[1] > +bounds[3])
  )
    throw new InputError('Invalid bbox');
  const restrict = filters(params);
  const threshold = encoder.threshold ?? 0.25;
  const effective = mode === 'hybrid' ? expand(q, aliases) : q;
  const terms = [...new Set(tokens(effective))];
  const query = q && mode !== 'keyword' ? await encoder.encode(effective, 'query') : null;
  if ('rank' in reader)
    return reader.rank({
      source: params.get('source'),
      filters: restrict,
      threshold,
      box: bounds?.map(Number),
      q,
      effective,
      mode,
      limit,
      query,
      version: encoder.version,
    });
  const results = [];
  for (const row of reader.candidates(params.get('source'), bounds?.map(Number))) {
    const { feature, text, vector, version } = row;
    if (!eligible(feature, restrict)) continue;
    const compatible = query && version === encoder.version;
    const words = new Set(tokens(text));
    const lexical = terms.length ? terms.filter((t) => words.has(t)).length / terms.length : 0;
    const cosine = compatible ? vector.reduce((s, x, i) => s + x * query[i], 0) : 0;
    if (q && (mode === 'semantic' ? cosine < threshold : !lexical && cosine < threshold)) continue;
    const exact = q && feature.properties.name.toLowerCase() === q.toLowerCase();
    const score =
      mode === 'semantic' ? cosine : (exact ? 2 : 0) + lexical + (mode === 'hybrid' ? cosine : 0);
    if (q) feature.score = Number(score.toFixed(4));
    results.push(feature);
  }
  results.sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || a.id.localeCompare(b.id));
  return {
    type: 'FeatureCollection',
    features: results.slice(0, limit),
    matched: results.length,
    query: effective,
  };
}
