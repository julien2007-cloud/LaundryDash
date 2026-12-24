import { useProfile } from './auth';
import { call } from './supabase';
import type { RiderSetup, Vehicle } from './types';
import { useLiveOnFocus } from './use-live';

export const VEHICLES: Record<Vehicle, string> = { motorbike: 'Motorbike', car: 'Car', bicycle: 'Bicycle', foot: 'On foot' };

export function useRiderSetup() {
  const { id } = useProfile();
  return useLiveOnFocus(`rider-setup-${id}`, () => call<RiderSetup>('rider_setup'), [{ table: 'riders', filter: `id=eq.${id}` }]);
}
