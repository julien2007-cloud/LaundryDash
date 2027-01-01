import { useEffect, useSyncExternalStore } from 'react';
import { isGoogleMap } from './google-map';
import { google, type GoogleRoad } from './roads';
import { ask } from './supabase';
import type { Point, Vehicle } from './types';

/** Only the place. Names stay with us. */
const bare = ({ lat, lng }: Point) => ({ lat, lng });
if (isGoogleMap) google.use(async (from, to, vehicle) => {
  const { off, road } = await ask<{ off?: boolean; road?: GoogleRoad | null }>('route', { from: bare(from), to: bare(to), vehicle });
  return off ? 'off' : road ?? null;
});

/** The way through every place in order, from Google where it can be. It changes by itself when Google answers. */
export function useWay(places: Point[], vehicle?: Vehicle | null) {
  const roads = useSyncExternalStore(google.watch, google.roads, google.roads);
  useEffect(() => { roads.ask(places, vehicle); }, [roads, places, vehicle]);
  return roads.along(places, vehicle);
}
