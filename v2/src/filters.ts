import { distance } from '@turf/distance';
import { pointToLineDistance } from '@turf/point-to-line-distance';
import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon';
import type { Geometry } from 'geojson';
import type { Feature } from './contracts.ts';

export class InputError extends Error {}
export type BusinessFilters = {
  near?: number[];
  category?: string;
  area?: string;
  always: boolean;
  wifi: boolean;
};

export function filters(params: URLSearchParams): BusinessFilters {
  const fields = ['lon', 'lat', 'radius'];
  const result: BusinessFilters = { always: false, wifi: false };
  if (fields.some((k) => params.has(k))) {
    const [lon, lat, r] = fields.map((k) => (params.get(k)?.trim() ? Number(params.get(k)) : NaN));
    if (
      ![lon, lat, r].every(Number.isFinite) ||
      Math.abs(lon) > 180 ||
      Math.abs(lat) > 90 ||
      r <= 0 ||
      r > 20000000
    )
      throw new InputError('Provide lon, lat and positive radius in metres');
    result.near = [lon, lat, r];
  }
  for (const key of ['category', 'area'] as const) {
    const value = params.get(key)?.trim();
    if (value && value.length > 120) throw new InputError('Filter too long');
    if (value) result[key] = value.toLowerCase();
  }
  for (const key of ['always', 'wifi'] as const) {
    if (params.has(key) && !['true', 'false'].includes(params.get(key)!))
      throw new InputError('Invalid ' + key);
    result[key] = params.get(key) === 'true';
  }
  return result;
}

function metres(point: number[], g: Geometry) {
  const units = { units: 'meters' as const };
  if (g.type === 'Point') return distance(point, g, units);
  if (g.type === 'LineString') return pointToLineDistance(point, g, units);
  if (g.type !== 'Polygon' && g.type !== 'MultiPolygon') throw Error('Unsupported geometry');
  if (booleanPointInPolygon(point, g)) return 0;
  const rings = g.type === 'Polygon' ? g.coordinates : g.coordinates.flat();
  return rings.reduce(
    (d, ring) =>
      Math.min(d, pointToLineDistance(point, { type: 'LineString', coordinates: ring }, units)),
    Infinity,
  );
}

export function eligible(feature: Feature, filter: BusinessFilters) {
  const props = feature.properties;
  for (const key of ['category', 'area'] as const)
    if (filter[key] && String(props[key] ?? '').toLowerCase() !== filter[key]) return false;
  if (
    filter.always &&
    !['24/7', '24 hours'].includes(String(props.opening_hours ?? props.hours).toLowerCase())
  )
    return false;
  if (
    filter.wifi &&
    !['wlan', 'yes', 'true'].includes(
      String(props.wifi ?? (props.internet_access === 'wlan' ? 'wlan' : '')).toLowerCase(),
    )
  )
    return false;
  if (filter.near && metres(filter.near.slice(0, 2), feature.geometry as Geometry) > filter.near[2])
    return false;
  return true;
}
