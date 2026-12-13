const byId = (id) => document.getElementById(id);
const map = L.map('map').setView([13.043, 80.235], 13);
const attribution =
  '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';
map.attributionControl.addAttribution(attribution);
L.control.scale({ imperial: false }).addTo(map);
// For a self-hosted XYZ server, replace these three settings together.
const tiles = {
  url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  maxZoom: 19,
  credit: attribution,
};
const streets = L.tileLayer(tiles.url, { maxZoom: tiles.maxZoom, attribution: tiles.credit });
byId('tiles').disabled = true;
fetch('/v2/map-config')
  .then((r) => r.json())
  .then((config) => {
    if (config.localStreets) {
      streets.setUrl('/v2/streets/{z}/{x}/{y}.png');
      byId('tiles').parentNode.lastChild.textContent = ' Local streets';
      byId('tiles').checked = true;
      streets.addTo(map);
    }
    byId('tiles').disabled = false;
    byId('tiles').onchange = (e) => (e.target.checked ? streets.addTo(map) : streets.remove());
  });
const group = L.featureGroup().addTo(map);
function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
function present(feature, i, labels) {
  const p = feature.properties;
  const layer = L.geoJSON(feature, {
    pointToLayer: (_, coords) =>
      L.marker(coords, {
        icon: L.divIcon({
          className: 'pin',
          iconSize: [29, 29],
          html: String(i + 1),
        }),
      }),
    style: { color: '#08765c', weight: 4 },
  }).addTo(group);
  const popup = element('div', '');
  popup.append(element('b', p.name));
  for (const [k, v] of Object.entries(p)) {
    if (k !== 'name')
      popup.append(element('p', k + ' · ' + (typeof v === 'object' ? JSON.stringify(v) : v)));
  }
  layer.bindPopup(popup);
  if (labels)
    layer.bindTooltip(element('span', p.name), {
      permanent: true,
      direction: 'bottom',
      offset: [0, 15],
    });
  const item = element('button', ''),
    number = element('span', i + 1),
    info = element('div', '');
  number.className = 'pin';
  info.append(
    element('b', p.name),
    element('p', [p.category, p.area, p.hours].filter(Boolean).join(' · ')),
  );
  if (p.description) info.append(element('p', p.description));
  item.append(number, info);
  item.onclick = () => {
    map.fitBounds(layer.getBounds(), { maxZoom: 16, animate: false });
    layer.openPopup();
  };
  byId('results').append(item);
}
let current;
async function run() {
  current?.abort();
  const request = (current = new AbortController());
  const q = byId('q').value.trim();
  const params = new URLSearchParams({ q, mode: byId('mode').value });
  const scoped = byId('area').checked;
  if (scoped) {
    const b = map.getBounds();
    params.set('bbox', [
      Math.max(-180, b.getWest()),
      Math.max(-90, b.getSouth()),
      Math.min(180, b.getEast()),
      Math.min(90, b.getNorth()),
    ]);
  }
  byId('status').textContent = 'Searching…';
  try {
    const response = await fetch('/v2/search?' + params, { signal: request.signal });
    if (!response.ok) throw Error(await response.text());
    const data = await response.json();
    if (current !== request) return;
    map.closePopup();
    group.clearLayers();
    byId('results').replaceChildren();
    data.features.forEach((f, i) => present(f, i, data.features.length <= 8 && map.getSize().x > 540));
    byId('status').textContent =
      data.features.length +
      ' of ' +
      data.matched +
      ' results' +
      (data.query !== q.toLowerCase() ? ' · ' + data.query : '');
    if (data.features.length && !scoped)
      map.fitBounds(group.getBounds(), {
        maxZoom: 15,
        padding: map.getSize().x > 540 ? [85, 65] : [28, 48],
        animate: false,
      });
  } catch (e) {
    if (!request.signal.aborted) byId('status').textContent = e.message;
  }
}
byId('search').onsubmit = (e) => {
  e.preventDefault();
  run();
};
byId('mode').onchange = run;
byId('area').onchange = run;
byId('reset').onclick = () => {
  byId('q').value = '';
  byId('area').checked = false;
  byId('mode').value = 'hybrid';
  run();
};
for (const button of byId('ideas').children)
  button.onclick = () => {
    byId('q').value = button.textContent;
    run();
  };
run();
