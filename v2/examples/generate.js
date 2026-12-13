import protobuf from 'protobufjs';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { osmJsonToPbf } from '@osmix/json';

const places = [
  [
    '01',
    'Lotus Pharmacy',
    13.0424,
    80.2338,
    'Pharmacy',
    'Prescription drugs and over-the-counter tablets',
    'T. Nagar',
    '24 hours',
  ],
  [
    '02',
    'Page & Pine',
    13.0501,
    80.2436,
    'Bookshop',
    'Secondhand novels, stationery and textbooks',
    'Teynampet',
    '10am – 7pm',
  ],
  [
    '03',
    'South Loop',
    13.0312,
    80.2291,
    'EV charging',
    'Fast charger for electric cars and scooters',
    'CIT Nagar',
    '24 hours',
  ],
  [
    '04',
    'Filter House',
    13.0369,
    80.2462,
    'Cafe',
    'Coffee, breakfast and fresh dosas',
    'Nandanam',
    '7am – 4pm',
  ],
  [
    '05',
    'The Reading Room',
    13.0477,
    80.2236,
    'Library',
    'Silent study desks, free Wi-Fi and laptop power sockets',
    'West Mambalam',
    '9am – 8pm',
  ],
  [
    '06',
    'Spoke Works',
    13.0541,
    80.2354,
    'Cycle repair',
    'Bicycle servicing, puncture repairs and spare tyres',
    'T. Nagar',
    '8am – 6pm',
  ],
];
const entries = places.map(([uid, label, north, east, category, details, area, hours]) => ({
  uid,
  label,
  north,
  east,
  category,
  details,
  attributes: { area, hours },
}));
const batch = (await protobuf.load(fileURLToPath(new URL('places.proto', import.meta.url)))).lookupType(
  'example.Batch',
);
await writeFile(new URL('places.pb', import.meta.url), batch.encode({ entries }).finish());

async function* sample() {
  yield {
    id: 1,
    lon: 80.2394,
    lat: 13.029,
    tags: { name: 'Demo Sports Centre', leisure: 'sports_centre' },
  };
  yield { id: 2, lon: 80.216, lat: 13.041 };
  yield { id: 3, lon: 80.218, lat: 13.046 };
  yield { id: 4, lon: 80.221, lat: 13.042 };
  yield { id: 5, refs: [2, 3, 4, 2], tags: { name: 'Sample Garden', leisure: 'park', area: 'yes' } };
  yield { id: 6, refs: [2, 4], tags: { name: 'Garden Trail', highway: 'footway' } };
}
const stream = osmJsonToPbf(
  { required_features: ['OsmSchema-V0.6', 'DenseNodes'], optional_features: [] },
  sample(),
);
await writeFile(
  new URL('small.osm.pbf', import.meta.url),
  new Uint8Array(await new Response(stream).arrayBuffer()),
);
