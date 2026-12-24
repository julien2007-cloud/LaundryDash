import { distanceKm, firstName, listed } from './format';
import type { Point, RiderHome, Trip } from './types';

/** `ready` is false for a stop that only makes sense after an earlier one. */
export type Stop = { key: string; name: string; at: Point; atLaundry: boolean; trips: Trip[]; ready: boolean };

/**
 * Every stop still to make, in order: halls the rider can go to now, the laundry, then halls that wait
 * for clean clothes from it. Of two halls, the one that makes the ride shorter comes first.
 * `first` is the stop the rider has already set off for.
 */
export function planRoute(home: RiderHome, here: Point | null, first?: string | null): Stop[] {
  const hall = (t: Trip, ready: boolean): Stop => ({ key: t.id, name: t.hostel.name, at: t.hostel, atLaundry: false, trips: [t], ready });
  const pickups = home.trips.filter((t) => t.kind === 'pickup');
  const waiting = home.trips.filter((t) => t.kind === 'return' && t.status === 'accepted');
  const now = home.trips.filter((t) => (t.kind === 'pickup') === (t.status === 'accepted')).map((t) => hall(t, true));
  const atLaundry = [...pickups, ...waiting].sort((a, b) => a.order_number - b.order_number);

  // Never move a rider away from a student they are already with.
  const start = now.find((s) => s.trips[0].kind === 'pickup' && s.trips[0].arrived_at)?.key ?? first;
  const length = (list: Stop[]) => {
    const points: Point[] = [...(here ? [here] : []), ...list.map((s) => s.at), ...(atLaundry.length ? [home.laundry] : [])];
    return points.slice(1).reduce((n, p, i) => n + distanceKm(points[i], p), 0);
  };
  const at = now.findIndex((s) => s.key === start);
  if (at > 0) now.unshift(...now.splice(at, 1));
  else if (at < 0 && now.length === 2 && length([now[1], now[0]]) < length(now)) now.reverse();

  const shop: Stop[] = atLaundry.length
    ? [{ key: 'laundry', name: home.laundry.name, at: home.laundry, atLaundry: true, trips: atLaundry, ready: atLaundry.some((t) => (t.kind === 'pickup') === (t.status === 'collected')) }]
    : [];
  return [...now, ...shop, ...waiting.map((t) => hall(t, false))];
}

/** What the rider does at a stop, like "Collect order 482 from Maya". */
export function taskAt(stop: Stop) {
  const orders = (list: Trip[]) => `order${list.length > 1 ? 's' : ''} ${listed(list.map((t) => t.order_number))}`;
  const [trip] = stop.trips;
  if (!stop.atLaundry) return trip.kind === 'pickup' ? `Collect ${orders([trip])} from ${firstName(trip.student)}` : `Return ${orders([trip])} to ${firstName(trip.student)}`;
  const drops = stop.trips.filter((t) => t.kind === 'pickup');
  const collects = stop.trips.filter((t) => t.kind === 'return');
  return [drops.length ? `Drop off ${orders(drops)}` : '', collects.length ? `Collect ${orders(collects)}` : ''].filter(Boolean).join('. ');
}
