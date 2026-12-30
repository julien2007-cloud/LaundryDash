import library from '@/lib/map-library.json';

/** One pin, ready to draw. `svg` is ours. `label` can be typed by anyone, so the page only ever shows it as text. */
export type PagePin = { id: string; lat: number; lng: number; label: string; named: boolean; svg: string; bg: string; top: number };
export type PageData = { dark: boolean; color: { ground: string; ink: string; muted: string; sheet: string; ring: string }; pins: PagePin[]; line: [number, number][]; dashed: boolean };
/** What the app can ask the page to do. `fit` shows all these [lng, lat] points. `follow` looks closely at one, turned to `heading`. */
export type PageCalls = { draw: [data: PageData]; fit: [points: [number, number][]]; follow: [center: [number, number], heading: number | null] };
export type PageMessage = 'ready' | 'moved' | 'broken';

/**
 * The map is a small web page inside the app: MapLibre draws free OpenStreetMap maps from OpenFreeMap. No key, no account.
 * Without internet, or if OpenFreeMap is down, the pins and the route still show on a plain background, and it keeps trying.
 */
export const MAP_PAGE = `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>${library.css}</style>
<style>
html,body,#map{margin:0;height:100%;overflow:hidden;background:transparent;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
.pin{display:flex;flex-direction:column;align-items:center;pointer-events:none}
.dot{box-sizing:border-box;width:42px;height:42px;border-radius:50%;border:3px solid var(--ring);display:flex;align-items:center;justify-content:center}
.dot svg{width:20px;height:20px}
.name{position:absolute;top:42px;white-space:nowrap;font:700 13px/18px system-ui,sans-serif;color:var(--ink);text-shadow:0 0 3px var(--sheet),0 0 3px var(--sheet),0 0 3px var(--sheet)}
.maplibregl-ctrl-bottom-right .maplibregl-ctrl-attrib{margin:0 10px 32px;padding:1px 8px;border-radius:8px;background:var(--sheet);font:11px/15px system-ui,sans-serif;color:var(--muted)}
.maplibregl-ctrl-attrib a{color:var(--muted)}
/* The small maps on a form have no panel over their bottom edge. */
@media (max-height:250px){.maplibregl-ctrl-bottom-right .maplibregl-ctrl-attrib{margin-bottom:6px}}
</style></head><body><div id="map"></div>
<script>${library.js}</script>
<script>
const send = (m) => (window.ReactNativeWebView ? window.ReactNativeWebView.postMessage(m) : parent.postMessage({ map: m }, '*'));
const GLIDE_MS = 1000;
const JUMP_KM = 0.5; // Further than this in one step is a new place, not a ride.
const pins = new Map();
let map, data, base, wanted, shown, retry;

function paint() {
  const ground = { id: 'ground', type: 'background', paint: { 'background-color': data.color.ground } };
  map.setStyle({
    version: 8,
    ...(base && { glyphs: base.glyphs, sprite: base.sprite }),
    sources: { ...(base && base.sources), way: { type: 'geojson', data: way(), attribution: '<a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>' } },
    layers: [...(base ? base.layers : [ground]), { id: 'way', type: 'line', source: 'way', layout: { 'line-join': 'round' }, paint: { 'line-width': 5 } }],
  }, { diff: false });
}
const way = () => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: data.line } });
function drawWay() {
  if (!map.getLayer('way')) return; // the style is still loading, and calls this again
  map.getSource('way').setData(way());
  map.setPaintProperty('way', 'line-color', data.color.ink);
  map.setPaintProperty('way', 'line-dasharray', data.dashed ? [2, 1.6] : undefined);
}
/** OpenFreeMap's dark map is almost black. These colours make its roads and names easy to read. */
const NIGHT = [
  [/^background$|residential/, '#1E1F23'], [/^water/, '#101A24'], [/park|wood/, '#1D3225'], [/^building/, '#292A2F'],
  [/^highway.*casing/, '#1E1F23'], [/^highway_(major|motorway)/, '#4A4D57'], [/^highway/, '#363840'],
];
function brighten(style) {
  for (const layer of style.layers) {
    const paint = layer.paint = layer.paint || {};
    if (layer.type === 'symbol') { paint['text-color'] = '#A4A6AF'; paint['text-halo-color'] = '#141518'; continue; }
    const colour = NIGHT.find(([id]) => id.test(layer.id));
    if (colour) paint[layer.type + '-color'] = colour[1];
    if (layer.id === 'building') paint['fill-outline-color'] = '#36373D';
  }
}
async function loadStyle(name) {
  clearTimeout(retry);
  try {
    const r = await fetch('https://tiles.openfreemap.org/styles/' + name);
    if (!r.ok) throw new Error();
    const style = await r.json();
    if (name === 'dark') brighten(style);
    if (name === wanted) { base = style; paint(); }
  } catch {
    if (name === wanted) retry = setTimeout(() => loadStyle(name), 5000);
  }
}

function movePin(pin, to) {
  cancelAnimationFrame(pin.frame);
  const from = pin.marker.getLngLat();
  const end = new maplibregl.LngLat(to.lng, to.lat);
  if (from.distanceTo(end) > JUMP_KM * 1000) { pin.marker.setLngLat(end); return; }
  const start = performance.now();
  const step = (now) => {
    const part = Math.max(0, Math.min(1, (now - start) / GLIDE_MS));
    pin.marker.setLngLat([from.lng + (end.lng - from.lng) * part, from.lat + (end.lat - from.lat) * part]);
    if (part < 1) pin.frame = requestAnimationFrame(step);
  };
  pin.frame = requestAnimationFrame(step);
}
function drawPin(p) {
  let pin = pins.get(p.id);
  if (!pin) {
    const el = document.createElement('div');
    el.className = 'pin';
    el.innerHTML = '<div class="dot"></div><div class="name"></div>';
    pin = { el, marker: new maplibregl.Marker({ element: el }).setLngLat([p.lng, p.lat]).addTo(map) };
    pins.set(p.id, pin);
  } else if (pin.lat !== p.lat || pin.lng !== p.lng) movePin(pin, p);
  pin.lat = p.lat; pin.lng = p.lng;
  pin.el.style.zIndex = p.top;
  pin.el.setAttribute('aria-label', p.label);
  pin.el.firstChild.style.background = p.bg;
  if (pin.svg !== p.svg) pin.el.firstChild.innerHTML = pin.svg = p.svg;
  pin.el.lastChild.textContent = p.named ? p.label : '';
}

function draw(next) {
  try {
    data = next;
    for (const [k, v] of Object.entries(data.color)) document.documentElement.style.setProperty('--' + k, v);
    if (!map) {
      map = new maplibregl.Map({ container: 'map', attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, maxZoom: 19, center: data.pins[0] ? [data.pins[0].lng, data.pins[0].lat] : [-0.187, 5.65], zoom: 15 });
      map.touchZoomRotate.disableRotation();
      map.keyboard.disableRotation();
      map.addControl(new maplibregl.AttributionControl({ compact: false }), 'bottom-right');
      map.on('style.load', drawWay);
      map.on('error', () => {}); // A missing piece of the map is not a reason to stop.
      for (const move of ['dragstart', 'zoomstart']) map.on(move, (e) => { if (e.originalEvent) { shown = null; send('moved'); } });
      map.on('resize', () => { if (shown) fit(shown, false); });
    }
    const style = data.dark ? 'dark' : 'liberty';
    if (style !== wanted) { wanted = style; base = null; paint(); loadStyle(style); }
    drawWay();
    for (const [id, pin] of pins) if (!data.pins.some((p) => p.id === id)) { cancelAnimationFrame(pin.frame); pin.marker.remove(); pins.delete(id); }
    data.pins.forEach(drawPin);
  } catch (e) { map = null; send('broken'); }
}
function fit(points, animate = Boolean(shown)) {
  if (!map || !points.length) return;
  shown = points;
  const duration = animate ? 500 : 0;
  if (points.length === 1) { map.easeTo({ center: points[0], zoom: 15, bearing: 0, duration }); return; }
  const box = points.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(points[0], points[0]));
  // Room for the back button above, and for a pin's name, the credits and the panel below. On a short screen, less above.
  const top = Math.max(30, Math.min(130, map.getContainer().clientHeight - 200));
  map.fitBounds(box, { padding: { top, right: 60, bottom: 95, left: 60 }, maxZoom: 17, duration });
}
function follow(center, heading) {
  if (!map) return;
  shown = null;
  map.easeTo({ center, zoom: 16, duration: GLIDE_MS, easing: (t) => t, ...(heading !== null && { bearing: heading }) });
}
send(window.maplibregl ? 'ready' : 'broken');
</script></body></html>`;
