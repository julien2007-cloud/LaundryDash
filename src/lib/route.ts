import { firstName, listed } from './format';
import { tripMinutes } from './roads';
import type { Place, Point, RouteTrip, Trip, Vehicle } from './types';

/** `ready` is false for a stop that only makes sense after an earlier one. */
export type Stop<T extends RouteTrip = Trip> = { key: string; name: string; at: Point; atLaundry: boolean; trips: T[]; ready: boolean };
type Work<T extends RouteTrip> = { laundry: Place; trips: T[]; vehicle?: Vehicle | null };

/**
 * Every stop still to make, in order: halls the rider can go to now, the laundry, then halls that wait
 * for clean clothes from it. Of two halls, the one that makes the ride quicker comes first.
 * `first` is the stop the rider has already set off for.
 */
export function planRoute<T extends RouteTrip>(home: Work<T>, here: Point | null, first?: string | null): Stop<T>[] {
  const hall = (t: T, ready: boolean): Stop<T> => ({ key: t.id, name: t.hostel.name, at: t.hostel, atLaundry: false, trips: [t], ready });
  const pickups = home.trips.filter((t) => t.kind === 'pickup');
  const waiting = home.trips.filter((t) => t.kind === 'return' && t.status === 'accepted');
  const now = home.trips.filter((t) => (t.kind === 'pickup') === (t.status === 'accepted')).map((t) => hall(t, true));
  const atLaundry = [...pickups, ...waiting].sort((a, b) => a.order_number - b.order_number);

  // Never move a rider away from a student they are already with.
  const start = now.find((s) => s.trips[0].kind === 'pickup' && s.trips[0].arrived_at)?.key ?? first;
  const length = (list: Stop<T>[]) => tripMinutes([...(here ? [here] : []), ...list.map((s) => s.at), ...(atLaundry.length ? [home.laundry] : [])], home.vehicle);
  const at = now.findIndex((s) => s.key === start);
  if (at > 0) now.unshift(...now.splice(at, 1));
  else if (at < 0 && now.length === 2 && length([now[1], now[0]]) < length(now)) now.reverse();

  const shop: Stop<T>[] = atLaundry.length
    ? [{ key: 'laundry', name: home.laundry.name, at: home.laundry, atLaundry: true, trips: atLaundry, ready: atLaundry.some((t) => (t.kind === 'pickup') === (t.status === 'collected')) }]
    : [];
  return [...now, ...shop, ...waiting.map((t) => hall(t, false))];
}

/** Minutes a rider usually spends at a stop: counting clothes at a hall, or handing bags over at the laundry. */
const AT_STOP = 3;
/** Minutes until the rider reaches each trip's hall, by trip, and until they are next at the laundry. Stops on the way count. */
export function arrivals(home: Work<RouteTrip>, stops: Stop<RouteTrip>[], here: Point) {
  const out: Record<string, number> = {};
  let clock = 0;
  let from = here;
  for (const s of stops) {
    clock += tripMinutes([from, s.at], home.vehicle);
    if (!s.atLaundry) out[s.trips[0].id] = Math.round(clock);
    else out.laundry ??= Math.round(clock);
    clock += AT_STOP;
    from = s.at;
  }
  out.laundry ??= Math.round(clock + tripMinutes([from, home.laundry], home.vehicle));
  return out;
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
