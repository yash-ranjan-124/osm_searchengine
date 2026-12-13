const $ = (id) => document.getElementById(id);
const blank = { type: 'FeatureCollection', features: [] };
const map = new maplibregl.Map({
  container: 'map',
  center: [80.235, 13.043],
  zoom: 13,
  renderWorldCopies: false,
  style: {
    version: 8,
    sources: {
      catalog: {
        type: 'vector',
        tiles: [location.origin + '/v2/tiles/{z}/{x}/{y}.pbf'],
        maxzoom: 18,
        attribution:
          '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      },
      hits: { type: 'geojson', data: blank },
    },
    layers: [{ id: 'base', type: 'background', paint: { 'background-color': '#e6efe9' } }],
  },
});
map.addControl(new maplibregl.NavigationControl());
map.addControl(new maplibregl.ScaleControl());
const labels = [];
const popup = new maplibregl.Popup();
function render(source, color) {
  for (const [kind, type, paint] of [
    ['Polygon', 'fill', { 'fill-color': color, 'fill-opacity': 0.35 }],
    ['LineString', 'line', { 'line-color': color, 'line-width': 3 }],
    [
      'Point',
      'circle',
      {
        'circle-color': color,
        'circle-radius': source === 'hits' ? 8 : 5,
        'circle-stroke-color': '#fff',
        'circle-stroke-width': 2,
      },
    ],
  ]) {
    const id = source + type;
    map.addLayer({
      id,
      type,
      source,
      ...(source === 'catalog' ? { 'source-layer': 'places' } : {}),
      filter: ['==', ['geometry-type'], kind],
      paint,
    });
    map.on('click', id, (e) =>
      popup.setLngLat(e.lngLat).setText(e.features[0].properties.name).addTo(map),
    );
  }
}
function bounds(features) {
  const box = new maplibregl.LngLatBounds();
  function include(c) {
    if (typeof c[0] === 'number') box.extend(c);
    else c.forEach(include);
  }
  features.forEach((f) => include(f.geometry.coordinates));
  return box;
}
let controller;
async function search() {
  controller?.abort();
  const request = (controller = new AbortController());
  const params = new URLSearchParams({ q: $('q').value, always: $('always').checked });
  const radius = $('radius').value;
  if (radius) {
    const center = map.getCenter();
    params.set('lon', center.lng);
    params.set('lat', center.lat);
    params.set('radius', radius);
  }
  $('status').textContent = 'Searching…';
  try {
    const res = await fetch('/v2/search?' + params, { signal: request.signal });
    if (!res.ok) throw Error(await res.text());
    const data = await res.json();
    if (controller !== request) return;
    popup.remove();
    map.getSource('hits').setData(data);
    $('results').replaceChildren();
    for (const label of labels.splice(0)) label.remove();
    if (data.features.length <= 8 && map.getCanvas().clientWidth > 520) {
      for (const f of data.features) {
        const el = document.createElement('span');
        el.className = 'place-label';
        el.textContent = f.properties.name;
        labels.push(
          new maplibregl.Marker({ element: el, offset: [0, 22] })
            .setLngLat(bounds([f]).getCenter())
            .addTo(map),
        );
      }
    }
    for (const feature of data.features) {
      const button = document.createElement('button');
      const p = feature.properties;
      button.textContent = [p.name, p.category].filter(Boolean).join(' · ');
      button.onclick = () => {
        const box = bounds([feature]);
        map.fitBounds(box, { maxZoom: 16, padding: 45 });
        popup
          .setLngLat(box.getCenter())
          .setText(p.description || p.name)
          .addTo(map);
      };
      $('results').append(button);
    }
    if (!radius && data.features.length)
      map.fitBounds(bounds(data.features), { maxZoom: 15, padding: 55, duration: 0 });
    $('status').textContent = data.features.length + ' of ' + data.matched + ' results';
  } catch (e) {
    if (!request.signal.aborted) $('status').textContent = e.message;
  }
}
$('search').onsubmit = (e) => {
  e.preventDefault();
  if (map.getSource('hits')) search();
};
map.on('load', () => {
  fetch('/v2/map-config')
    .then((r) => r.json())
    .then((config) => {
      if (!config.localStreets) return;
      map.addSource('streets', {
        type: 'raster',
        tileSize: 256,
        tiles: [location.origin + '/v2/streets/{z}/{x}/{y}.png'],
      });
      map.addLayer({ id: 'streets', type: 'raster', source: 'streets' }, 'catalogfill');
    });
  render('catalog', '#879f9b');
  render('hits', '#07654d');
  $('background').onchange = () => {
    for (const type of ['circle', 'fill', 'line'])
      map.setLayoutProperty(
        'catalog' + type,
        'visibility',
        $('background').checked ? 'visible' : 'none',
      );
  };
  $('background').onchange();
  $('radius').onchange = $('always').onchange = search;
  search();
});
