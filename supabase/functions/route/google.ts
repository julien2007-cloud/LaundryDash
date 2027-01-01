// What we ask Google, and how its answer becomes the road the app draws.
type Point = { lat: number; lng: number };
export type Vehicle = 'motorbike' | 'car' | 'bicycle' | 'foot';
type Step = { polyline?: { encodedPolyline?: string }; staticDuration?: string; navigationInstruction?: { maneuver?: string; instructions?: string } };
type Route = { distanceMeters?: number; duration?: string; staticDuration?: string; warnings?: string[]; legs?: { steps?: Step[] }[] };
export type Reply = { routes?: Route[] };

/** `points` are [lat, lng] and `seconds[i]` is the time from the start to `points[i]`. A turn is at `points[i]`. */
export type Road = { points: [number, number][]; seconds: number[]; turns: { i: number; way: string; text: string }[]; warning?: string };

/**
 * Motorbikes get the roads and traffic of a car. Google's own motorbike routes cost more, and only 1,000 a month are free.
 * Google has no cycling routes we can count on in Ghana, so a bicycle gets roads without motorways. The app knows its speed.
 */
export function question(from: Point, to: Point, vehicle: Vehicle, shorter: boolean) {
  const at = (p: Point) => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } });
  const walking = vehicle === 'foot';
  return {
    origin: at(from), destination: at(to), travelMode: walking ? 'WALK' : 'DRIVE',
    ...(!walking && { routingPreference: vehicle === 'bicycle' ? 'TRAFFIC_UNAWARE' : 'TRAFFIC_AWARE' }),
    ...(vehicle === 'bicycle' && { routeModifiers: { avoidHighways: true } }),
    ...(shorter && { computeAlternativeRoutes: true, ...(!walking && { requestedReferenceRoutes: ['SHORTER_DISTANCE'] }) }),
    polylineQuality: 'HIGH_QUALITY', languageCode: 'en-GB', units: 'METRIC',
  };
}

const WAY: Record<string, string> = {
  TURN_LEFT: 'left', TURN_SHARP_LEFT: 'left', TURN_RIGHT: 'right', TURN_SHARP_RIGHT: 'right',
  TURN_SLIGHT_LEFT: 'keepLeft', RAMP_LEFT: 'keepLeft', FORK_LEFT: 'keepLeft', TURN_SLIGHT_RIGHT: 'keepRight', RAMP_RIGHT: 'keepRight', FORK_RIGHT: 'keepRight',
  UTURN_LEFT: 'back', UTURN_RIGHT: 'back', ROUNDABOUT_LEFT: 'round', ROUNDABOUT_RIGHT: 'round', STRAIGHT: 'on', MERGE: 'on',
};
const secondsOf = (t?: string) => Number.parseFloat(t ?? '') || 0;
const metres = (a: [number, number], b: [number, number]) => Math.hypot((a[0] - b[0]) * 0.9933, a[1] - b[1]) * 111320;

/** Google packs a line into text. See "Encoded Polyline Algorithm Format" in its documentation. */
export function unpack(text: string): [number, number][] {
  const points: [number, number][] = [];
  let [at, lat, lng] = [0, 0, 0];
  const next = () => {
    let [value, shift, byte] = [0, 0, 0];
    do { byte = text.charCodeAt(at++) - 63; value |= (byte & 31) << shift; shift += 5; } while (byte >= 32);
    return value & 1 ? ~(value >> 1) : value >> 1;
  };
  while (at < text.length) { lat += next(); lng += next(); points.push([lat / 1e5, lng / 1e5]); }
  return points;
}

const SHORT: [RegExp, string][] = [[/\bRd\b/g, 'Road'], [/\bAve\b/g, 'Avenue'], [/\bHwy\b/g, 'Highway'], [/\bCres\b/g, 'Crescent'], [/\bLn\b/g, 'Lane'], [/\bSt(?=$|,| towards| and)/g, 'Street']];
/** Google's words, short enough to read and to say while riding: one name for a street that has several, and no short forms. */
export const plain = (text: string) => SHORT.reduce((t, [from, to]) => t.replace(from, to), text.split('\n')[0].replace(/\/[^,]*?(?=,| towards | and |$)/g, ''));

/** The shortest way. One that takes over a third longer than the quickest, like through a traffic jam, doesn't count. */
export function pick(reply: Reply, vehicle: Vehicle): Road | null {
  const routes = (reply.routes ?? []).filter((r) => r.legs?.some((l) => l.steps?.length));
  const quickest = Math.min(...routes.map((r) => secondsOf(r.duration)));
  const [best] = routes.filter((r) => secondsOf(r.duration) <= quickest * 4 / 3).sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0));
  if (!best) return null;
  /** How much slower today's traffic is than an empty road. */
  const busy = secondsOf(best.duration) / secondsOf(best.staticDuration) || 1;
  const road: Road = { points: [], seconds: [], turns: [] };
  for (const step of best.legs!.flatMap((l) => l.steps ?? [])) {
    const line = unpack(step.polyline?.encodedPolyline ?? '');
    if (!line.length) continue;
    const { maneuver = '', instructions = '' } = step.navigationInstruction ?? {};
    if (road.points.length && WAY[maneuver] && instructions) road.turns.push({ i: road.points.length - 1, way: WAY[maneuver], text: plain(instructions) });
    const time = secondsOf(step.staticDuration) * busy;
    const long = line.slice(1).reduce((n, p, i) => n + metres(line[i], p), 0);
    for (const [i, p] of line.entries()) {
      const last = road.points.at(-1);
      if (last && last[0] === p[0] && last[1] === p[1]) continue;
      road.seconds.push((road.seconds.at(-1) ?? 0) + (last && i && long ? time * metres(line[i - 1], p) / long : 0));
      road.points.push(p);
    }
  }
  if (road.points.length < 2) return null;
  // Google wants its warning shown with every walking route.
  if (vehicle === 'foot') road.warning = best.warnings?.[0] ?? 'Google’s walking routes are new. Some roads may have no pavement.';
  return road;
}
