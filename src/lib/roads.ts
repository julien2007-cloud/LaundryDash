import { distanceKm } from './format';
import data from './roads-data.json';
import type { Point, Vehicle } from './types';

/** Something to do at a junction. `i` is its place in the road's points, and `exit` counts the ways off a roundabout. */
export type Turn = { i: number; way: 'left' | 'right' | 'keepLeft' | 'keepRight' | 'back' | 'round' | 'on'; exit?: number; onto: string; /** Google's own words for it. */ text?: string };
/**
 * A way along the roads. `points` stay on the road. `lead` is how far the start is from it and `tail` how far the end is, in metres.
 * `minutes[i]` is the riding time from the start to `points[i]`, and `last` is the time from the road to the door.
 * `google` is true when Google worked it out, and not this file.
 */
export type Road = { points: Point[]; minutes: number[]; lead: number; tail: number; last: number; turns: Turn[]; google?: boolean; warning?: string };

const KM = 111.32; // one degree, near enough this close to the equator
const metres = (a: Point, b: Point) => Math.hypot((a.lat - b.lat) * 0.9933, a.lng - b.lng) * KM * 1000;
const FASTEST: Record<Vehicle, number> = { motorbike: 99, car: 99, bicycle: 13, foot: 4.5 };
/** Between a road and a door, or a rider standing off the road. */
const SLOW = 5;
/** Further than this from any road we know, there is no route. */
const REACH = 400;
/** A gap this short can be crossed on foot when the way round by road takes longer. */
const HOP = 150;
/** A rider within this many metres of their route is still on it. */
const ON_ROUTE = 35;
/** A phone's place is often this far off, so a rider this close to the road is drawn on it. */
const SNAP = 25;

/** The roads of the city. Each road has two junctions, a kind and a name, and its points from `start[r]` up to `start[r + 1]`. */
type City = {
  from: Int32Array; to: Int32Array; kind: Uint8Array; name: Uint16Array; long: Float32Array;
  start: Uint32Array; lat: Int32Array; lng: Int32Array; box: Int32Array;
  /** The roads at junction j are `ways[first[j]]` up to `ways[first[j + 1]]`, each as its road times 2, plus 1 for going backwards. */
  first: Uint32Array; ways: Uint32Array;
};
let city: City | null = null;

/** Unpacks the roads the first time a route is needed. `scripts/roads.mjs` describes how they are packed. */
function open(): City {
  if (city) return city;
  const text = atob(data.data);
  const n = data.roads;
  let at = 0;
  const next = () => {
    let value = 0;
    for (let size = 1; ; size *= 128) {
      const byte = text.charCodeAt(at++);
      if (byte < 128) return value + byte * size;
      value += (byte - 128) * size;
    }
  };
  const signed = () => { const v = next(); return v % 2 ? -(v + 1) / 2 : v / 2; };
  const c: City = {
    from: new Int32Array(n), to: new Int32Array(n), kind: new Uint8Array(n), name: new Uint16Array(n), long: new Float32Array(n),
    start: new Uint32Array(n + 1), lat: new Int32Array(data.points), lng: new Int32Array(data.points), box: new Int32Array(n * 4),
    first: new Uint32Array(data.junctions + 2), ways: new Uint32Array(n * 2),
  };
  let [junction, lat, lng, p] = [0, 0, 0, 0];
  for (let r = 0; r < n; r++) {
    junction += signed();
    c.from[r] = junction;
    c.to[r] = junction + signed();
    c.kind[r] = next();
    c.name[r] = next();
    c.start[r] = p;
    let [south, west, north, east, long] = [1e9, 1e9, -1e9, -1e9, 0];
    for (let left = next() + 2; left > 0; left--, p++) {
      const [y, x] = [lat, lng];
      lat += signed(); lng += signed();
      c.lat[p] = lat; c.lng[p] = lng;
      if (p > c.start[r]) long += Math.hypot((lat - y) * 0.9933, lng - x);
      if (lat < south) south = lat;
      if (lat > north) north = lat;
      if (lng < west) west = lng;
      if (lng > east) east = lng;
    }
    c.long[r] = long * KM / 100;
    c.box[r * 4] = south; c.box[r * 4 + 1] = west; c.box[r * 4 + 2] = north; c.box[r * 4 + 3] = east;
    c.first[c.from[r] + 2]++; c.first[c.to[r] + 2]++;
  }
  c.start[n] = p;
  for (let j = 2; j < c.first.length; j++) c.first[j] += c.first[j - 1];
  for (let r = 0; r < n; r++) { c.ways[c.first[c.from[r] + 1]++] = r * 2; c.ways[c.first[c.to[r] + 1]++] = r * 2 + 1; }
  return (city = c);
}

const oneWay = (c: City, r: number) => (c.kind[r] & 2) !== 0;
const isRound = (c: City, r: number) => (c.kind[r] & 1) !== 0;
const speedOf = (c: City, r: number) => data.speeds[c.kind[r] >> 2];
/** Service roads and tracks come last in the list of kinds. */
const isMinor = (c: City, r: number) => c.kind[r] >> 2 >= data.speeds.length - 2;
const pointAt = (c: City, p: number): Point => ({ lat: c.lat[p] / 1e5, lng: c.lng[p] / 1e5 });
const lineOf = (c: City, r: number) => Array.from({ length: c.start[r + 1] - c.start[r] }, (_, i) => pointAt(c, c.start[r] + i));

/** The closest place on a line: which piece it is on, how far along the whole line, and how far away. */
function nearest(line: Point[], p: Point) {
  let best = { away: Infinity, piece: 0, at: line[0], along: 0 };
  let done = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const [a, b] = [line[i], line[i + 1]];
    const [dy, dx] = [b.lat - a.lat, b.lng - a.lng];
    const t = Math.max(0, Math.min(1, ((p.lat - a.lat) * dy + (p.lng - a.lng) * dx) / (dy * dy + dx * dx || 1)));
    const at = { lat: a.lat + dy * t, lng: a.lng + dx * t };
    const away = metres(at, p);
    const length = metres(a, b);
    if (away < best.away) best = { away, piece: i, at, along: done + length * t };
    done += length;
  }
  return { ...best, share: done ? best.along / done : 0 };
}

type Spot = ReturnType<typeof nearest> & { road: number };
function onRoad(p: Point): Spot | null {
  const c = open();
  let best: Spot | null = null;
  let reach = REACH;
  const [lat, lng] = [p.lat * 1e5, p.lng * 1e5];
  for (let r = 0, b = 0; r < data.roads; r++, b += 4) {
    const slack = reach * 100 / KM;
    if (lat < c.box[b] - slack || lat > c.box[b + 2] + slack || lng < c.box[b + 1] - slack || lng > c.box[b + 3] + slack) continue;
    const n = nearest(lineOf(c, r), p);
    if (n.away <= reach) { best = { ...n, road: r }; reach = n.away; }
  }
  return best;
}

/** The part of a road between two places on it, in the direction travelled. */
function part(line: Point[], a: Spot | null, b: Spot | null): Point[] {
  const [from, to] = [a ? a.along : 0, b ? b.along : Infinity];
  if (from > to) return part(line, b, a).reverse();
  return [...(a ? [a.at] : [line[0]]), ...line.slice(a ? a.piece + 1 : 1, b ? b.piece + 1 : -1), b ? b.at : line[line.length - 1]];
}

type Leg = { road: number; points: Point[]; /** The junction it ends at. */ end: number };
/** The roads of the shortest way, in order, by A*. */
function search(start: Spot, end: Spot, vehicle: Vehicle): Leg[] | null {
  const c = open();
  const top = FASTEST[vehicle];
  const walking = vehicle === 'foot';
  /** Metres, and a little more on slow roads, so a few metres less is no reason to take a rough track. */
  const cost = (r: number, share: number) => c.long[r] * share * (1 + SLOWNESS / pace(speedOf(c, r), top));
  const may = (r: number, back: boolean) => !back || walking || !oneWay(c, r);
  const least = 1 + SLOWNESS / pace(45, top);

  const size = data.junctions + 1;
  const best = new Float64Array(size).fill(Infinity);
  /** How each junction was reached: from which one (-1 for the start), and along which road. */
  const cameFrom = new Int32Array(size);
  const cameBy = new Uint32Array(size);
  const closed = new Uint8Array(size);
  // A small heap of [guess of the whole trip, junction].
  const heap: [number, number][] = [];
  const push = (item: [number, number]) => {
    let i = heap.push(item) - 1;
    for (; i > 0; i = (i - 1) >> 1) { const up = (i - 1) >> 1; if (heap[up][0] <= item[0]) break; heap[i] = heap[up]; heap[up] = item; }
  };
  const pop = () => {
    const first = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      let i = 0;
      for (;;) {
        let k = 2 * i + 1;
        if (k >= heap.length) break;
        if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k++;
        if (heap[k][0] >= last[0]) break;
        heap[i] = heap[k]; i = k;
      }
      heap[i] = last;
    }
    return first;
  };
  const [endLat, endLng] = [end.at.lat * 1e5, end.at.lng * 1e5];
  const visit = (way: number, far: number, previous: number) => {
    const r = way >> 1;
    const back = way % 2 === 1;
    const junction = back ? c.from[r] : c.to[r];
    if (far >= best[junction]) return;
    best[junction] = far;
    cameFrom[junction] = previous;
    cameBy[junction] = way;
    const p = back ? c.start[r] : c.start[r + 1] - 1;
    push([far + Math.hypot((c.lat[p] - endLat) * 0.9933, c.lng[p] - endLng) * KM / 100 * least, junction]);
  };
  if (may(start.road, false)) visit(start.road * 2, cost(start.road, 1 - start.share), -1);
  if (may(start.road, true)) visit(start.road * 2 + 1, cost(start.road, start.share), -1);

  // Both on the same road: go straight there if that direction is allowed.
  let finish: { far: number; junction: number; back: boolean } | null = null;
  if (start.road === end.road && may(start.road, start.along > end.along)) finish = { far: cost(start.road, Math.abs(end.share - start.share)), junction: -1, back: start.along > end.along };
  while (heap.length) {
    const [guess, junction] = pop();
    if (finish && guess >= finish.far) break;
    if (closed[junction]) continue;
    closed[junction] = 1;
    const far = best[junction];
    for (const back of [false, true]) {
      if (!may(end.road, back) || (back ? c.to[end.road] : c.from[end.road]) !== junction) continue;
      const whole = far + cost(end.road, back ? 1 - end.share : end.share);
      if (!finish || whole < finish.far) finish = { far: whole, junction, back };
    }
    for (let k = c.first[junction]; k < c.first[junction + 1]; k++) if (may(c.ways[k] >> 1, c.ways[k] % 2 === 1)) visit(c.ways[k], far + cost(c.ways[k] >> 1, 1), junction);
  }
  if (!finish) return null;

  const last = lineOf(c, end.road);
  if (finish.junction < 0) return [{ road: start.road, points: part(last, start, end), end: -1 }];
  const legs: Leg[] = [{ road: end.road, points: finish.back ? part(last, end, null).reverse() : part(last, null, end), end: -1 }];
  for (let j = finish.junction; j >= 0; j = cameFrom[j]) {
    const [r, back] = [cameBy[j] >> 1, cameBy[j] % 2 === 1];
    const line = lineOf(c, r);
    const points = cameFrom[j] >= 0 ? line : back ? part(line, null, start) : part(line, start, null);
    legs.push({ road: r, points: back ? points.reverse() : points, end: j });
  }
  return legs.reverse();
}
/** How many metres longer a way may be to save a minute. */
const SLOWNESS = 60;
const pace = (speed: number, top: number) => Math.min(speed, top) * 1000 / 60; // metres a minute

/** How far each side of a junction to look for which way the road goes. */
const BEND_M = 18;
/** The place `far` metres along a line from point `i`, forwards or backwards. */
function along(line: Point[], i: number, far: number, by: 1 | -1) {
  let left = far;
  for (; line[i + by]; i += by) {
    const length = metres(line[i], line[i + by]);
    if (length >= left) return { lat: line[i].lat + (line[i + by].lat - line[i].lat) * left / length, lng: line[i].lng + (line[i + by].lng - line[i].lng) * left / length };
    left -= length;
  }
  return line[i];
}
/** How far one direction is turned from another, from -180 (left) to 180 (right). */
const bend = (from: number, to: number) => ((to - from + 540) % 360) - 180;

/** What to do at each junction on the way. Where the road just goes on, it says nothing. `starts[k]` is where leg k starts in `points`. */
function turnsOn(legs: Leg[], points: Point[], starts: number[], walking: boolean): Turn[] {
  const c = open();
  const turns: Turn[] = [];
  /** The other roads you could take at the end of a leg. */
  const others = (k: number) => {
    const list: number[] = [];
    for (let w = c.first[legs[k].end]; w < c.first[legs[k].end + 1]; w++) {
      const r = c.ways[w] >> 1;
      if (r !== legs[k].road && r !== legs[k + 1].road && (walking || c.ways[w] % 2 === 0 || !oneWay(c, r))) list.push(c.ways[w]);
    }
    return list;
  };
  for (let k = 0; k < legs.length - 1; k++) {
    const i = starts[k + 1];
    const onto = data.names[c.name[legs[k + 1].road]];
    if (isRound(c, legs[k + 1].road)) {
      if (isRound(c, legs[k].road)) continue;
      // Count the ways off, up to the one to take.
      let [exit, out] = [1, k + 1];
      for (; out < legs.length - 1 && isRound(c, legs[out + 1].road); out++) if (others(out).some((w) => !isRound(c, w >> 1) && !isMinor(c, w >> 1))) exit++;
      if (out < legs.length - 1) turns.push({ i, way: 'round', exit, onto: data.names[c.name[legs[out + 1].road]] });
      k = out;
      continue;
    }
    const choices = others(k);
    if (!choices.length || i < 1) continue;
    const before = bearing(along(points, i, BEND_M, -1), points[i]);
    const angle = bend(before, bearing(points[i], along(points, i, BEND_M, 1)));
    const side = angle < 0 ? 'left' : 'right';
    const last = turns[turns.length - 1];
    if (Math.abs(angle) >= 40) {
      // Crossing a wide road can be two short turns to the same side. That is one turn for a rider.
      if (last && last.way === side && lineMetres(points.slice(last.i, i + 1)) < 25) { last.onto = onto || last.onto; continue; }
      turns.push({ i, way: Math.abs(angle) > 155 ? 'back' : side, onto });
      continue;
    }
    // A fork: another road goes on nearly the same way. Staying on the same street, or the bigger road going straight on, needs no words.
    if (isMinor(c, legs[k + 1].road) || (onto && onto === data.names[c.name[legs[k].road]])) continue;
    const fork = choices.filter((w) => !isMinor(c, w >> 1) && (Math.abs(angle) >= 12 || c.kind[w >> 1] >> 2 <= c.kind[legs[k + 1].road] >> 2)).map((w) => {
      const line = lineOf(c, w >> 1);
      if (w % 2) line.reverse();
      return bend(before, bearing(line[0], along(line, 0, BEND_M, 1)));
    }).find((other) => Math.abs(other) < 40);
    if (fork !== undefined) turns.push({ i, way: angle < fork ? 'keepLeft' : 'keepRight', onto });
  }
  return turns;
}

function find(from: Point, to: Point, vehicle: Vehicle): Road | null {
  const [start, end] = [onRoad(from), onRoad(to)];
  const legs = start && end && search(start, end, vehicle);
  if (!legs) return null;
  const top = FASTEST[vehicle];
  const slow = pace(SLOW, top);
  const points = [start.at];
  const minutes = [start.away / slow];
  const starts: number[] = [];
  for (const leg of legs) {
    starts.push(points.length - 1);
    const speed = pace(speedOf(open(), leg.road), top);
    for (const p of leg.points) {
      const length = metres(points[points.length - 1], p);
      if (length < 0.5) continue;
      minutes.push(minutes[minutes.length - 1] + length / speed);
      points.push(p);
    }
  }
  const last = end.away / slow;
  const gap = metres(from, to);
  // Quicker to walk straight there. Then there is no road, only a walk.
  if (gap <= HOP && gap / slow < minutes[minutes.length - 1] + last) return { points: [], minutes: [], lead: gap, tail: 0, last: gap / slow, turns: [] };
  return { points, minutes, lead: start.away, tail: end.away, last, turns: turnsOn(legs, points, starts, vehicle === 'foot') };
}

type Known = { to: Point; vehicle: Vehicle; road: Road | null; from: Point; at: number };
/** The routes worked out last, newest first. A rider moving along one keeps it, so the line doesn't jump about. */
const ours: Known[] = [];
const googles: Known[] = [];
const keep = (list: Known[], one: Omit<Known, 'at'>) => { list.unshift({ ...one, at: Date.now() }); list.length = Math.min(list.length, 24); };

/** A known route that someone at `from` is still on, with what is left of it from there. `stray` is how far off it they may be. */
function follow(list: Known[], from: Point, to: Point, by: Vehicle, stray = ON_ROUTE): { road: Road | null; known: Known } | null {
  for (const r of list) {
    if (r.vehicle !== by || r.to.lat !== to.lat || r.to.lng !== to.lng) continue;
    const gap = metres(from, to);
    /** From here it is only a short walk. */
    const hop = (road: Road) => ({ known: r, road: { ...road, points: [], minutes: [], lead: gap, tail: 0, last: gap / pace(SLOW, FASTEST[by]), turns: [] } });
    if (r.road?.google && r.road.points.length < 2 && gap <= HOP) return hop(r.road);
    if (!r.road || r.road.points.length < 2) { if (metres(r.from, from) < (r.road ? 5 : ON_ROUTE)) return { road: r.road, known: r }; continue; }
    const n = nearest(r.road.points, from);
    // At the end of the road, on the way to the door.
    if (n.share > 0.999 && gap <= HOP && n.away <= Math.max(stray, r.road.tail + 10)) return hop(r.road);
    // Someone who starts off the road has not left the route while they come to it.
    if (n.away > Math.max(stray, n.along < 5 ? r.road.lead + 10 : 0)) continue;
    // What is left of it from here.
    const { points, minutes, turns } = r.road;
    const [a, b] = [points[n.piece], points[n.piece + 1]];
    const at = minutes[n.piece] + (minutes[n.piece + 1] - minutes[n.piece]) * (metres(a, n.at) / (metres(a, b) || 1));
    const lead = n.away / pace(SLOW, FASTEST[by]);
    return { known: r, road: {
      ...r.road, lead: n.away, points: [n.at, ...points.slice(n.piece + 1)], minutes: [lead, ...minutes.slice(n.piece + 1).map((m) => m - at + lead)],
      turns: turns.filter((t) => t.i > n.piece).map((t) => ({ ...t, i: t.i - n.piece })),
    } };
  }
  return null;
}

/** The shortest way along the roads: Google's if we have it, and otherwise our own. Null outside the area we have roads for. */
export function roadBetween(from: Point, to: Point, vehicle: Vehicle | null = 'motorbike'): Road | null {
  const by = vehicle ?? 'motorbike';
  const known = follow(googles, from, to, by)?.road;
  if (known) return known;
  const own = follow(ours, from, to, by);
  if (own) return own.road;
  const road = find(from, to, by);
  keep(ours, { to, vehicle: by, road, from });
  return road;
}

/** What the server function `route` sends: points as [lat, lng], seconds from the start to each, and the turns. */
export type GoogleRoad = { points: [number, number][]; seconds: number[]; turns: { i: number; way: Turn['way']; text: string }[]; warning?: string };
type Asker = (from: Point, to: Point, vehicle: Vehicle) => Promise<GoogleRoad | null | 'off'>;
let asker: Asker | null = null;
/** Every question to Google counts towards its free limit, so there is a rest between two about the same place. */
const REST_MS = 15000;
/** After this long without an answer, our own roads show. */
const PATIENCE_MS = 6000;
/** Traffic changes, so a long way is asked for again after this long, if the rider has moved on. */
const OLD_MS = 8 * 60000;
/** When there are no Google routes to have, for example because today's are used up. */
const OFF_MS = 10 * 60000;
const FAILED_MS = 60000;
let offUntil = 0;
/** After a failure, our own way stays on the map until Google answers again. Otherwise the line would blink at each try. */
let failing = false;
const asked = new Map<string, { at: number; busy: boolean }>();
const keyOf = (to: Point, by: Vehicle) => `${to.lat},${to.lng},${by}`;
const isWaiting = (to: Point, by: Vehicle) => { const a = asked.get(keyOf(to, by)); return Boolean(a?.busy && Date.now() - a.at < PATIENCE_MS); };
/** A question without an answer after this long is lost. */
const LOST_MS = 30000;
/** Whether a question may go out now. */
const mayAsk = (to: Point, by: Vehicle) => { const a = asked.get(keyOf(to, by)); return Boolean(asker) && Date.now() >= offUntil && (!a || Date.now() - a.at >= (a.busy ? LOST_MS : REST_MS)); };
/** Whether Google's way will be here in a moment. */
const isComing = (to: Point, by: Vehicle) => { const a = asked.get(keyOf(to, by)); return Boolean(asker) && !failing && Date.now() >= offUntil && (!a?.busy || isWaiting(to, by)); };
/** Too close for a route. */
const NEAR_M = 30;
/** Google knew no way from about here, so asking again is no use. */
const noWay = (from: Point, to: Point, by: Vehicle) => googles.some((r) => !r.road && r.vehicle === by && r.to.lat === to.lat && r.to.lng === to.lng && metres(r.from, from) < 500);

function fromGoogle(g: GoogleRoad, from: Point, to: Point, by: Vehicle): Road {
  const slow = pace(SLOW, FASTEST[by]);
  const points = g.points.map(([lat, lng]) => ({ lat, lng }));
  const [lead, tail, gap] = [metres(from, points[0]), metres(points[points.length - 1], to), metres(from, to)];
  // Google gives a bicycle the time of a car.
  let ridden = 0;
  const minutes = points.map((p, i) => lead / slow + (by === 'bicycle' ? (ridden += i ? metres(points[i - 1], p) : 0) / pace(FASTEST.bicycle, FASTEST.bicycle) : g.seconds[i] / 60));
  const last = tail / slow;
  if (gap <= HOP && gap / slow < minutes[minutes.length - 1] + last) return { points: [], minutes: [], lead: gap, tail: 0, last: gap / slow, turns: [], google: true };
  return { points, minutes, lead, tail, last, turns: g.turns.map((t) => ({ ...t, onto: '' })), google: true, warning: g.warning };
}

async function askOne(from: Point, to: Point, by: Vehicle) {
  const state = { at: Date.now(), busy: true };
  asked.set(keyOf(to, by), state);
  setTimeout(changed, PATIENCE_MS + 50);
  setTimeout(changed, REST_MS + 50);
  try {
    const road = await asker!(from, to, by);
    failing = road === 'off';
    if (road === 'off') { offUntil = Date.now() + OFF_MS; setTimeout(changed, OFF_MS + 50); } else keep(googles, { to, vehicle: by, from, road: road && fromGoogle(road, from, to, by) });
  } catch {
    failing = true;
    offUntil = Date.now() + FAILED_MS; // no internet, or the server function is not online yet
    setTimeout(changed, FAILED_MS + 50);
  }
  state.busy = false;
  changed();
}
/** Asks Google for each part of a way that we don't have from it yet, or that is old. */
function askFor(places: Point[], vehicle?: Vehicle | null) {
  const by = vehicle ?? 'motorbike';
  places.slice(1).forEach((to, i) => {
    const from = places[i];
    if (metres(from, to) < NEAR_M || !mayAsk(to, by) || noWay(from, to, by)) return;
    const have = follow(googles, from, to, by);
    const old = have?.road && Date.now() - have.known.at > OLD_MS && metres(have.known.from, from) > 300 && (have.road.minutes.at(-1) ?? 0) > 5;
    if (!have || old) askOne(from, to, by);
  });
}

/** Changes each time Google answers, so the pages that use it draw again. */
let roads = { along: alongRoads, ask: askFor };
const watchers = new Set<() => void>();
const changed = () => { roads = { along: alongRoads, ask: askFor }; watchers.forEach((tell) => tell()); };
export const google = {
  /** Without this, every way comes from our own roads. */
  use: (by: Asker | null) => { asker = by; },
  watch: (tell: () => void) => { watchers.add(tell); return () => { watchers.delete(tell); }; },
  roads: () => roads,
};

/** Without a road map: roads are about 1.4 times a straight line, and campus riding averages about 15 km/h. */
const guess = (a: Point, b: Point, vehicle: Vehicle | null = 'motorbike') => ((distanceKm(a, b) * 1.4) / Math.min(15, FASTEST[vehicle ?? 'motorbike'])) * 60;
const exact = (a: Point, b: Point, vehicle?: Vehicle | null) => {
  // Google's answer is a moment away, and working it out here would hold the phone up.
  if (isWaiting(b, vehicle ?? 'motorbike') && !follow(googles, a, b, vehicle ?? 'motorbike')?.road) return guess(a, b, vehicle);
  const road = roadBetween(a, b, vehicle);
  return road ? (road.minutes.at(-1) ?? 0) + road.last : guess(a, b, vehicle);
};
export const rideMinutes = (a: Point, b: Point, vehicle?: Vehicle | null) => Math.max(1, Math.round(exact(a, b, vehicle)));

/**
 * The way through every place in order. `line` follows the roads. `walks` are the short parts off them, like from the road to a door,
 * and any part we have no roads for. `start` is where to draw a rider who is at the first place. `turns` lead to the second place.
 * `minutes` is null while Google is working it out, and when there is only one place. `google` is true when all of it is Google's.
 */
export type Way = { line: Point[]; walks: [Point, Point][]; start: Point; turns: Turn[]; metres: number; minutes: number | null; google: boolean; warning?: string };
/** A rider who leaves Google's way keeps seeing it up to this far off, until the new one comes. */
const STRAY_M = 300;
export function alongRoads(places: Point[], vehicle?: Vehicle | null): Way {
  const by = vehicle ?? 'motorbike';
  const way: Way = { line: [], walks: [], start: places[0], turns: [], metres: 0, minutes: places.length > 1 ? 0 : null, google: true };
  for (let i = 1; i < places.length; i++) {
    const [from, to] = [places[i - 1], places[i]];
    let road = follow(googles, from, to, by)?.road ?? null;
    if (!road && metres(from, to) >= NEAR_M && !noWay(from, to, by) && isComing(to, by)) {
      road = follow(googles, from, to, by, STRAY_M)?.road ?? null;
      // Nothing to draw yet. Showing our own way for a second would make the line jump.
      if (!road && (isWaiting(to, by) || mayAsk(to, by))) { way.minutes = null; continue; }
    }
    road ??= roadBetween(from, to, vehicle);
    if (way.minutes !== null) way.minutes += road ? (road.minutes.at(-1) ?? 0) + road.last : guess(from, to, vehicle);
    if (!road?.points.length) { way.walks.push([from, to]); way.metres += road?.lead ?? distanceKm(from, to) * 1400; continue; }
    const { points, lead, tail, turns } = road;
    if (!road.google) way.google = false;
    way.warning ??= road.warning;
    if (i === 1) { way.turns = turns; if (lead <= SNAP) way.start = points[0]; else way.walks.push([from, points[0]]); }
    if (tail > SNAP) way.walks.push([points[points.length - 1], to]);
    way.line.push(...points);
    way.metres += lead + lineMetres(points) + tail;
  }
  return way;
}
/** Riding time through every place in order. */
export const tripMinutes = (places: Point[], vehicle?: Vehicle | null) => places.slice(1).reduce((n, p, i) => n + exact(places[i], p, vehicle), 0);

/** How long a line is, in metres. */
export const lineMetres = (points: Point[]) => points.slice(1).reduce((n, p, i) => n + metres(points[i], p), 0);

/** Which way `b` is from `a`, in degrees from north. */
export const bearing = (a: Point, b: Point) => (Math.atan2(b.lng - a.lng, (b.lat - a.lat) * 0.9933) * 180 / Math.PI + 360) % 360;

/** How far along the road to look for which way it goes, and how far ahead of the rider the map looks. */
const LOOK_M = 40;
const AHEAD_M = 50;
/** Where a map that rides along looks: a little ahead of the first point, turned the way the line goes. Too close to the end, it doesn't turn. */
export function lookAhead(line: Point[]): { center: Point; heading: number | null } {
  const [here] = line;
  let left = LOOK_M;
  let to = here;
  for (let i = 1; i < line.length && left > 0; i++) {
    const length = metres(line[i - 1], line[i]);
    const share = length > left ? left / length : 1;
    to = { lat: line[i - 1].lat + (line[i].lat - line[i - 1].lat) * share, lng: line[i - 1].lng + (line[i].lng - line[i - 1].lng) * share };
    left -= length;
  }
  if (metres(here, to) < 12) return { center: here, heading: null };
  const share = AHEAD_M / metres(here, to);
  return { center: { lat: here.lat + (to.lat - here.lat) * share, lng: here.lng + (to.lng - here.lng) * share }, heading: bearing(here, to) };
}
