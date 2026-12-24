import { useProfile } from './auth';
import { listed } from './format';
import { call } from './supabase';
import type { LaundryRider, LaundryRiders } from './types';
import { useLive } from './use-live';

/** The laundry's riders and open invites. Access rules limit the live rows to its own. */
export function useRiders() {
  const { id } = useProfile();
  return useLive(`riders-${id}`, () => call<LaundryRiders>('laundry_riders'), [{ table: 'riders' }, { table: 'orders' }]);
}

/** What a rider is doing now, in a few words. */
export function doing(r: LaundryRider) {
  const [t] = r.current;
  if (r.current.length > 1) return `Orders ${listed(r.current.map((x) => x.order_number))}`;
  if (t) {
    if (t.kind === 'pickup') return `${t.status === 'accepted' ? 'Going to collect' : 'Bringing'} order ${t.order_number}`;
    return `${t.status === 'accepted' ? 'Coming for' : 'Returning'} order ${t.order_number}`;
  }
  if (r.is_paused) return 'You paused this rider';
  if (!r.setup_done) return 'Adding their photo and ID';
  return `${r.is_online ? 'Free' : 'Offline'}, ${r.trips_today === 1 ? '1 trip' : `${r.trips_today} trips`} today`;
}
