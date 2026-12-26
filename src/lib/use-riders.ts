import { useProfile } from './auth';
import { listed } from './format';
import { call } from './supabase';
import type { LaundryRider, LaundryRiders, RouteTrip } from './types';
import { useLive } from './use-live';

/** The laundry's riders and open invites. Access rules limit the live rows to its own. */
export function useRiders() {
  const { id } = useProfile();
  return useLive(`riders-${id}`, () => call<LaundryRiders>('laundry_riders'), [{ table: 'riders' }, { table: 'orders' }]);
}

/** What a rider with orders is doing, in a few words. */
export function onTrips(trips: Pick<RouteTrip, 'kind' | 'status' | 'order_number'>[]) {
  const [t] = trips;
  if (trips.length > 1) return `Orders ${listed(trips.map((x) => x.order_number))}`;
  if (t.kind === 'pickup') return `${t.status === 'accepted' ? 'Going to collect' : 'Bringing'} order ${t.order_number}`;
  return `${t.status === 'accepted' ? 'Coming for' : 'Returning'} order ${t.order_number}`;
}
/** What a rider is doing now, in a few words. */
export function doing(r: LaundryRider) {
  if (r.current.length) return onTrips(r.current);
  if (r.is_paused) return 'You paused this rider';
  if (!r.setup_done) return 'Adding their photo and ID';
  return `${r.is_online ? 'Free' : 'Offline'}, ${r.trips_today === 1 ? '1 trip' : `${r.trips_today} trips`} today`;
}
