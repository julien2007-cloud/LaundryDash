import { call } from './supabase';
import type { LaundryHome } from './types';
import { useLive } from './use-live';

export function useLaundryHome(owner: string) {
  // The laundry's own id is not known yet, and access rules already limit live rows to its orders.
  return useLive(`laundry-${owner}`, () => call<LaundryHome>('laundry_home'), [{ table: 'orders' }]);
}
