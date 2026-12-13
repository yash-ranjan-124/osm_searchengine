export interface Options {
  mode?: 'keyword' | 'semantic' | 'hybrid';
  limit?: number;
  source?: string;
  area?: string;
  category?: string;
  always?: boolean;
  wifi?: boolean;
  lat?: number;
  lon?: number;
  radius?: number;
  bbox?: [west: number, south: number, east: number, north: number];
  signal?: AbortSignal;
}
export interface Results {
  type: 'FeatureCollection';
  matched: number;
  query: string;
  features: Array<{
    type: 'Feature';
    id: string;
    score?: number;
    properties: { name: string; source: string; [key: string]: unknown };
    geometry: {
      type: 'Point' | 'LineString' | 'Polygon' | 'MultiPolygon';
      coordinates: number[] | number[][] | number[][][] | number[][][][];
    };
  }>;
}
export class OpenPlace {
  constructor(baseURL: string | URL, transport?: typeof fetch);
  search(query?: string, options?: Options): Promise<Results>;
}
