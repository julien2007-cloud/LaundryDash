import { useProfile } from './auth';
import { call } from './supabase';
import type { LaundrySetup } from './types';
import { useLiveOnFocus } from './use-live';

/** Reloads when the laundry's row changes, so an approval shows up at once. */
export function useLaundrySetup() {
  const { id } = useProfile();
  return useLiveOnFocus(`setup-${id}`, () => call<LaundrySetup>('laundry_setup'), [{ table: 'laundries', filter: `owner_id=eq.${id}` }]);
}
