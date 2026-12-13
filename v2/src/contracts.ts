export type Feature = {
  type: 'Feature';
  id: string;
  properties: { source: string; name: string; [key: string]: unknown };
  geometry: { type: string; coordinates: unknown };
  score?: number;
};
export type Encoder = {
  version: string;
  threshold?: number;
  encode(text: string, kind?: 'passage' | 'query'): Promise<Float32Array>;
};
export type Put = (
  feature: Feature,
  text: string,
  vector: Float32Array,
  version: string,
) => Promise<void> | void;
export type Work<T> = (
  put: Put,
  remove: (id: string) => void | Promise<void>,
  unchanged: (id: string, text: string, version: string, feature: Feature) => boolean | Promise<boolean>,
) => Promise<T>;
export type Writer = { transaction<T>(work: Work<T>): Promise<T> };
export type RequestPlan = {
  filters: import('./filters.ts').BusinessFilters;
  threshold: number;
  source: string | null;
  box?: number[];
  q: string;
  effective: string;
  mode: string;
  limit: number;
  query: Float32Array | null;
  version: string;
};
export type Collection = {
  type: 'FeatureCollection';
  features: Feature[];
  matched: number;
  query: string;
};
export type Reader =
  | { rank(plan: RequestPlan): Promise<Collection> }
  | {
      candidates(
        source: string | null,
        box?: number[],
      ): Iterable<{ feature: Feature; text: string; vector: Float32Array; version: string }>;
    };
