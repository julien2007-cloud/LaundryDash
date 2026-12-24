import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import type { Point } from './types';

/** Where each hall is, by name. Loaded once it is needed. */
export function useHalls(needed: boolean) {
  const [halls, setHalls] = useState<Record<string, Point> | null>(null);
  const load = needed && !halls;
  useEffect(() => {
    if (!load) return;
    let stopped = false;
    supabase.from('hostels').select('name, lat, lng').then(({ data }) => {
      if (data && !stopped) setHalls(Object.fromEntries(data.map((h) => [h.name, { lat: h.lat, lng: h.lng }])));
    });
    return () => { stopped = true; };
  }, [load]);
  return halls ?? {};
}
