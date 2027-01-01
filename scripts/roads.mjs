// npm run roads   downloads the roads of Accra again, with their names, and writes src/lib/roads-data.json.
// Run it when roads change, or change AREA when Laundry Express starts in another city. It needs no account.
// Roads © OpenStreetMap contributors, under the Open Database License. The app says so on its maps.
import { Buffer } from 'node:buffer';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// From Kasoa to Tema, and from the sea to Aburi. A rider can start from home and still get a real route.
const AREA = { south: 5.52, west: -0.38, north: 5.80, east: 0.04 };
// Usual speeds in km/h, with junctions and bumps counted in. The app lowers them for a bicycle or on foot.
const SPEED = { motorway: 45, trunk: 35, primary: 30, secondary: 28, tertiary: 24, unclassified: 20, residential: 18, living_street: 12, service: 15, track: 10 };
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'lib', 'roads-data.json');

/** Asked for in two halves, because the whole city at once is too much for the free server. */
async function download() {
  const kinds = Object.keys(SPEED).flatMap((k) => (/^(motorway|trunk|primary|secondary|tertiary)$/.test(k) ? [k, `${k}_link`] : [k])).join('|');
  const middle = (AREA.south + AREA.north) / 2;
  const halves = [];
  for (const [south, north] of [[AREA.south, middle], [middle, AREA.north]]) {
    const data = `[out:json][timeout:120];way["highway"~"^(${kinds})$"](${south},${AREA.west},${north},${AREA.east});out body geom;`;
    let half = null;
    for (const host of ['overpass-api.de', 'overpass.private.coffee', 'overpass-api.de']) {
      const r = await fetch(`https://${host}/api/interpreter`, { method: 'POST', body: new URLSearchParams({ data }), headers: { 'User-Agent': 'road-map-builder/1.0' } }).catch(() => null);
      if (r?.ok) { half = await r.json(); break; }
      await new Promise((ok) => setTimeout(ok, 5000));
    }
    if (!half) throw new Error('OpenStreetMap is busy. Wait a minute and run this again.');
    halves.push(half);
  }
  return halves;
}

const metres = (a, b) => Math.hypot((a[0] - b[0]) * 1.1057, (a[1] - b[1]) * 1.1077); // 1e-5 degrees near the equator
/** Drops points that sit within 3 metres of a straight line. */
function simplify(line) {
  if (line.length < 3) return line;
  const [a, b] = [line[0], line[line.length - 1]];
  let far = 0, at = 0;
  for (let i = 1; i < line.length - 1; i++) {
    const [dx, dy, px, py] = [b[0] - a[0], b[1] - a[1], line[i][0] - a[0], line[i][1] - a[1]];
    const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
    const d = metres([t * dx, t * dy], [px, py]);
    if (d > far) { far = d; at = i; }
  }
  return far <= 3 ? [a, b] : [...simplify(line.slice(0, at + 1)).slice(0, -1), ...simplify(line.slice(at))];
}

// Files already downloaded can be given instead: node scripts/roads.mjs south.json north.json
const files = process.argv.slice(2);
const halves = files.length ? files.map((f) => JSON.parse(readFileSync(f, 'utf8'))) : await download();
// A road across the middle is in both halves.
const all = [...new Map(halves.flatMap((h) => h.elements).map((w) => [w.id, w])).values()];
const ways = all.filter((w) => w.type === 'way' && w.nodes.length > 1 && !['private', 'no'].includes(w.tags.motor_vehicle ?? w.tags.access) && !['parking_aisle', 'driveway'].includes(w.tags.service));
const uses = new Map(), place = new Map();
for (const w of ways) w.nodes.forEach((n, i) => {
  uses.set(n, (uses.get(n) ?? 0) + (i === 0 || i === w.nodes.length - 1 ? 2 : 1));
  place.set(n, [Math.round(w.geometry[i].lat * 1e5), Math.round(w.geometry[i].lon * 1e5)]);
});

/** Pieces of road between two junctions. */
let pieces = [];
for (const w of ways) {
  const kind = w.tags.highway.replace('_link', '');
  const round = ['roundabout', 'circular'].includes(w.tags.junction);
  const one = w.tags.oneway === '-1' ? -1 : w.tags.oneway === 'yes' || (w.tags.oneway !== 'no' && (round || kind === 'motorway')) ? 1 : 0;
  let start = 0;
  for (let i = 1; i < w.nodes.length; i++) {
    if (uses.get(w.nodes[i]) < 2) continue;
    const nodes = w.nodes.slice(start, i + 1);
    if (one < 0) nodes.reverse();
    pieces.push({ from: nodes[0], to: nodes[nodes.length - 1], one: one ? 1 : 0, round, name: w.tags.name ?? w.tags.ref ?? '', kind, line: nodes.map((n) => place.get(n)) });
    start = i;
  }
}

// Keep only roads you can both reach and leave, so every trip has a route.
const walk = (forward) => {
  const next = new Map();
  const add = (a, b) => (next.get(a) ?? next.set(a, []).get(a)).push(b);
  for (const p of pieces) { if (forward || !p.one) add(p.from, p.to); if (!forward || !p.one) add(p.to, p.from); }
  return (first) => { const seen = new Set([first]), todo = [first]; while (todo.length) for (const n of next.get(todo.pop()) ?? []) if (!seen.has(n)) { seen.add(n); todo.push(n); } return seen; };
};
const [ahead, behind] = [walk(true), walk(false)];
let best = new Set();
for (const p of pieces) {
  if (best.has(p.from)) continue;
  const b = behind(p.from);
  const both = new Set([...ahead(p.from)].filter((n) => b.has(n)));
  if (both.size > best.size) best = both;
  if (best.size > uses.size / 8) break;
}
pieces = pieces.filter((p) => best.has(p.from) && best.has(p.to));

const numbers = (list) => { const seen = new Map(list.map((x, i) => [x, i])); return (x) => seen.get(x) ?? seen.set(x, seen.size).get(x); };
const id = numbers([]);
const nameId = numbers(['']);
const names = [''];
const kinds = Object.keys(SPEED);
// Small numbers take one byte and bigger ones more, so a whole city fits in the app. A minus sign is kept in the last bit.
const bytes = [];
const put = (n) => { for (; n > 127; n = Math.floor(n / 128)) bytes.push((n % 128) + 128); bytes.push(n); };
const signed = (n) => put(n < 0 ? -n * 2 - 1 : n * 2);
// Each road: its first junction, its other one, what it is, its name, how many points, then the points.
// Junctions and points are steps from the one before. Points are in 1e-5 degrees.
let [before, lat, lng, points] = [0, 0, 0, 0];
for (const p of pieces) {
  const [from, to, name] = [id(p.from), id(p.to), nameId(p.name)];
  if (name === names.length) names.push(p.name);
  const line = simplify(p.line);
  signed(from - before); signed(to - from); before = from;
  put(kinds.indexOf(p.kind) * 4 + p.one * 2 + (p.round ? 1 : 0)); put(name); put(line.length - 2);
  for (const [a, b] of line) { signed(a - lat); signed(b - lng); [lat, lng] = [a, b]; }
  points += line.length;
}
const data = { updated: halves[0].osm3s.timestamp_osm_base.slice(0, 10), junctions: id('count'), roads: pieces.length, points, speeds: Object.values(SPEED), names, data: Buffer.from(bytes).toString('base64') };
writeFileSync(out, `${JSON.stringify(data)}\n`);
console.log(`${pieces.length} roads, ${data.junctions} junctions, ${points} points and ${names.length} names written, ${Math.round(JSON.stringify(data).length / 1024)} KB`);
