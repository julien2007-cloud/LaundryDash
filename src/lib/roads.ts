import { distanceKm } from './format';
import data from './roads-data.json';
import type { Point, Vehicle } from './types';

/** A way along the roads. `minutes[i]` is the riding time from the start to `points[i]`. */
export type Road = { points: Point[]; minutes: number[] };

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

type Segment = { from: number; to: number; oneWay: boolean; speed: number; metres: number; line: Point[]; box: [number, number, number, number] };
type Step = { road: Segment; back: boolean };
let map: { segments: Segment[]; steps: Step[][] } | null = null;

/** Unpacks the roads the first time a route is needed. */
function open() {
  if (map) return map;
  const segments: Segment[] = [];
  const steps: Step[][] = Array.from({ length: data.junctions }, () => []);
  const r = data.roads;
  let lat = 0, lng = 0;
  for (let i = 0; i < r.length;) {
    const [from, to, oneWay, speed, length, count] = [r[i], r[i + 1], r[i + 2] === 1, r[i + 3], r[i + 4], r[i + 5]];
    i += 6;
    const line: Point[] = [];
    const box: Segment['box'] = [99, 199, -99, -199];
    for (let n = 0; n < count; n++, i += 2) {
      lat += r[i]; lng += r[i + 1];
      const p = { lat: lat / 1e5, lng: lng / 1e5 };
      line.push(p);
      box[0] = Math.min(box[0], p.lat); box[1] = Math.min(box[1], p.lng); box[2] = Math.max(box[2], p.lat); box[3] = Math.max(box[3], p.lng);
    }
    const road = { from, to, oneWay, speed, metres: length, line, box };
    segments.push(road);
    steps[from].push({ road, back: false });
    steps[to].push({ road, back: true });
  }
  return (map = { segments, steps });
}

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

type Spot = ReturnType<typeof nearest> & { road: Segment };
function onRoad(p: Point): Spot | null {
  let best: Spot | null = null;
  let reach = REACH;
  for (const road of open().segments) {
    const slack = reach / 1000 / KM;
    if (p.lat < road.box[0] - slack || p.lat > road.box[2] + slack || p.lng < road.box[1] - slack || p.lng > road.box[3] + slack) continue;
    const n = nearest(road.line, p);
    if (n.away <= reach) { best = { ...n, road }; reach = n.away; }
  }
  return best;
}

/** The part of a road between two places on it, in the direction travelled. */
function part(road: Segment, a: Spot | null, b: Spot | null): Point[] {
  const [from, to] = [a ? a.along : 0, b ? b.along : Infinity];
  if (from > to) return part(road, b, a).reverse();
  return [...(a ? [a.at] : [road.line[0]]), ...road.line.slice(a ? a.piece + 1 : 1, b ? b.piece + 1 : -1), b ? b.at : road.line[road.line.length - 1]];
}

function search(from: Point, to: Point, vehicle: Vehicle): Road | null {
  const [start, end] = [onRoad(from), onRoad(to)];
  if (!start || !end) return null;
  const top = FASTEST[vehicle];
  const walking = vehicle === 'foot';
  const pace = (road: Segment) => Math.min(road.speed, top) * 1000 / 60; // metres a minute
  const cost = (road: Segment, share: number) => (road.metres * share) / pace(road);
  const may = (road: Segment, back: boolean) => !back || !road.oneWay || walking;
  const quickest = Math.min(45, top) * 1000 / 60;

  const { steps } = open();
  const best = new Float64Array(steps.length).fill(Infinity);
  const came = new Map<number, { junction: number | null; step: Step }>();
  const closed = new Uint8Array(steps.length);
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
        let c = 2 * i + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
        if (heap[c][0] >= last[0]) break;
        heap[i] = heap[c]; i = c;
      }
      heap[i] = last;
    }
    return first;
  };
  const visit = (junction: number, at: Point, time: number, previous: number | null, step: Step) => {
    if (time >= best[junction]) return;
    best[junction] = time;
    came.set(junction, { junction: previous, step });
    push([time + metres(at, end.at) / quickest, junction]);
  };
  const ends = (road: Segment, back: boolean) => (back ? road.line[0] : road.line[road.line.length - 1]);
  if (may(start.road, false)) visit(start.road.to, ends(start.road, false), cost(start.road, 1 - start.share), null, { road: start.road, back: false });
  if (may(start.road, true)) visit(start.road.from, ends(start.road, true), cost(start.road, start.share), null, { road: start.road, back: true });

  // Both on the same road: go straight there if that direction is allowed.
  let finish: { time: number; junction: number | null; back: boolean } | null = null;
  if (start.road === end.road && may(start.road, start.along > end.along)) finish = { time: cost(start.road, Math.abs(end.share - start.share)), junction: null, back: start.along > end.along };
  while (heap.length) {
    const [guess, junction] = pop();
    if (finish && guess >= finish.time) break;
    if (closed[junction]) continue;
    closed[junction] = 1;
    const time = best[junction];
    for (const back of [false, true]) {
      if (!may(end.road, back) || (back ? end.road.to : end.road.from) !== junction) continue;
      const whole = time + cost(end.road, back ? 1 - end.share : end.share);
      if (!finish || whole < finish.time) finish = { time: whole, junction, back };
    }
    for (const step of steps[junction]) if (may(step.road, step.back)) visit(step.back ? step.road.from : step.road.to, ends(step.road, step.back), time + cost(step.road, 1), junction, step);
  }
  if (!finish) return null;

  const legs: { road: Segment; points: Point[] }[] = [];
  if (finish.junction === null) legs.push({ road: start.road, points: part(start.road, start, end) });
  else {
    legs.push({ road: end.road, points: finish.back ? part(end.road, end, null).reverse() : part(end.road, null, end) });
    for (let j: number | null = finish.junction; j !== null;) {
      const { junction, step }: { junction: number | null; step: Step } = came.get(j)!;
      const line = junction !== null ? step.road.line : step.back ? part(step.road, null, start) : part(step.road, start, null);
      legs.unshift({ road: step.road, points: step.back ? [...line].reverse() : line });
      j = junction;
    }
  }
  const slow = Math.min(SLOW, top) * 1000 / 60;
  const points = [from];
  const minutes = [0];
  const go = (p: Point, speed: number) => {
    const length = metres(points[points.length - 1], p);
    if (length < 0.5) return;
    minutes.push(minutes[minutes.length - 1] + length / speed);
    points.push(p);
  };
  go(start.at, slow);
  for (const leg of legs) for (const p of leg.points) go(p, pace(leg.road));
  go(to, slow);
  const gap = metres(from, to);
  if (gap <= HOP && gap / slow < minutes[minutes.length - 1]) return { points: [from, to], minutes: [0, gap / slow] };
  return { points, minutes };
}

/** The routes worked out last, newest first. A rider moving along one keeps it, so the line doesn't jump about. */
const recent: { to: Point; vehicle: Vehicle; road: Road | null; from: Point }[] = [];

/** The quickest way along the roads. Null outside the area we have roads for. */
export function roadBetween(from: Point, to: Point, vehicle: Vehicle | null = 'motorbike'): Road | null {
  const by = vehicle ?? 'motorbike';
  for (const r of recent) {
    if (r.vehicle !== by || r.to.lat !== to.lat || r.to.lng !== to.lng) continue;
    if (!r.road) { if (metres(r.from, from) < ON_ROUTE) return null; continue; }
    if (r.road.points.length < 2) continue;
    const n = nearest(r.road.points, from);
    if (n.away > ON_ROUTE) continue;
    // What is left of it from here.
    const { points, minutes } = r.road;
    const [a, b] = [points[n.piece], points[n.piece + 1]];
    const at = minutes[n.piece] + (minutes[n.piece + 1] - minutes[n.piece]) * (metres(a, n.at) / (metres(a, b) || 1));
    return { points: [from, ...points.slice(n.piece + 1)], minutes: [0, ...minutes.slice(n.piece + 1).map((m) => m - at)] };
  }
  const road = search(from, to, by);
  recent.unshift({ to, vehicle: by, road, from });
  recent.length = Math.min(recent.length, 24);
  return road;
}

/** Without a road map: roads are about 1.4 times a straight line, and campus riding averages about 15 km/h. */
const guess = (a: Point, b: Point, vehicle: Vehicle | null = 'motorbike') => ((distanceKm(a, b) * 1.4) / Math.min(15, FASTEST[vehicle ?? 'motorbike'])) * 60;
const exact = (a: Point, b: Point, vehicle?: Vehicle | null) => roadBetween(a, b, vehicle)?.minutes.at(-1) ?? guess(a, b, vehicle);
export const rideMinutes = (a: Point, b: Point, vehicle?: Vehicle | null) => Math.max(1, Math.round(exact(a, b, vehicle)));

/** One line through every place in order. `known` is false if any part had to be drawn straight. */
export function alongRoads(places: Point[], vehicle?: Vehicle | null) {
  let known = true;
  const points = places.slice(0, 1);
  for (let i = 1; i < places.length; i++) {
    const road = roadBetween(places[i - 1], places[i], vehicle);
    if (!road) known = false;
    points.push(...(road ? road.points.slice(1) : [places[i]]));
  }
  return { points, known };
}
/** Riding time through every place in order. */
export const tripMinutes = (places: Point[], vehicle?: Vehicle | null) => places.slice(1).reduce((n, p, i) => n + exact(places[i], p, vehicle), 0);

/** How long a line is, in metres. */
export const lineMetres = (points: Point[]) => points.slice(1).reduce((n, p, i) => n + metres(points[i], p), 0);

/** How far along the road to look for which way it goes, and how far ahead of the rider the map looks. */
const LOOK_M = 40;
const AHEAD_M = 80;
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
  const heading = (Math.atan2(to.lng - here.lng, (to.lat - here.lat) * 0.9933) * 180 / Math.PI + 360) % 360;
  const share = AHEAD_M / metres(here, to);
  return { center: { lat: here.lat + (to.lat - here.lat) * share, lng: here.lng + (to.lng - here.lng) * share }, heading };
}
