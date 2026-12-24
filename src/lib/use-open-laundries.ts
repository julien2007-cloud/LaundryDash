import { call } from './supabase';
import type { OpenLaundry } from './types';
import { useLive } from './use-live';

export const useOpenLaundries = () => useLive('laundries', () => call<OpenLaundry[]>('open_laundries'), [{ table: 'laundries' }]);
