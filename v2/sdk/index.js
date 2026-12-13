/** Browser and Node ESM client. Keep imports on the server. */
export class OpenPlace {
  constructor(baseURL, transport = globalThis.fetch) {
    this.base = new URL(baseURL);
    this.transport = transport;
  }
  async search(query = '', options = {}) {
    const url = new URL(
      'v2/search',
      this.base.href.endsWith('/') ? this.base.href : this.base.href + '/',
    );
    const { signal, ...filters } = options;
    for (const [k, v] of Object.entries(filters)) {
      if (v != null) url.searchParams.set(k, String(v));
    }
    url.searchParams.set('q', query);
    const response = await this.transport(url, { signal });
    if (!response.ok) throw new Error('Search failed (HTTP ' + response.status + ')');
    const data = await response.json();
    if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features))
      throw new TypeError('Expected GeoJSON FeatureCollection');
    return data;
  }
}
