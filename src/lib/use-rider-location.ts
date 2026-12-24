import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { call } from './supabase';
import type { Point } from './types';

const SEND_EVERY_MS = 5000;

/** Asked when a rider goes online, so the question never covers a new order. */
export const askForLocation = () => Location.requestForegroundPermissionsAsync().catch(() => {});

/** While `active`, follows this phone. While `share` too, the student can see the rider coming. */
export function useRiderLocation(active: boolean, share: boolean) {
  const [here, setHere] = useState<Point | null>(null);
  const [denied, setDenied] = useState(false);

  // An old position would give wrong minutes for the next order.
  useEffect(() => (active ? () => setHere(null) : undefined), [active]);
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let sub: Location.LocationSubscription | undefined;
    let lastSent = 0;
    (async () => {
      const { granted } = await Location.requestForegroundPermissionsAsync();
      if (stopped) return;
      setDenied(!granted);
      if (!granted) return;
      const s = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: SEND_EVERY_MS, distanceInterval: 5 },
        ({ coords }) => {
          const point = { lat: coords.latitude, lng: coords.longitude };
          setHere(point);
          if (!share || Date.now() - lastSent < SEND_EVERY_MS) return;
          lastSent = Date.now();
          call('report_location', { p_lat: point.lat, p_lng: point.lng }).catch(() => {}); // the next position tries again
        },
      );
      if (stopped) s.remove();
      else sub = s;
    })().catch(() => setDenied(true));
    return () => { stopped = true; sub?.remove(); };
  }, [active, share]);

  return { here, denied };
}
