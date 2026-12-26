import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { call } from './supabase';
import type { Point } from './types';

const SEND_EVERY_MS = 5000;
/** A rider who stands still gives no new positions, so the last one is sent again before the student's map drops them. */
const STILL_HERE_MS = 30000;
const TOO_OLD_MS = 300000;

/** Asked when a rider goes online, so the question never covers a new order. */
export const askForLocation = () => Location.requestForegroundPermissionsAsync().catch(() => {});

/** While `active`, follows this phone. While `share` too, the student and the laundry can see the rider. `arrivals` gives the minutes left to each stop. */
export function useRiderLocation(active: boolean, share: boolean, arrivals: (at: Point) => Record<string, number>) {
  const [here, setHere] = useState<Point | null>(null);
  const [denied, setDenied] = useState(false);
  const minutes = useRef(arrivals);
  useEffect(() => { minutes.current = arrivals; });

  // An old position would give wrong minutes for the next order.
  useEffect(() => (active ? () => setHere(null) : undefined), [active]);
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let sub: Location.LocationSubscription | undefined;
    let lastSent = 0;
    let last: { point: Point; at: number } | null = null;
    const send = (point: Point) => {
      lastSent = Date.now();
      call('report_location', { p_lat: point.lat, p_lng: point.lng, p_minutes: minutes.current(point) }).catch(() => {}); // the next position tries again
    };
    const still = setInterval(() => {
      if (share && last && Date.now() - lastSent >= STILL_HERE_MS && Date.now() - last.at < TOO_OLD_MS) send(last.point);
    }, 5000);
    (async () => {
      const { granted } = await Location.requestForegroundPermissionsAsync();
      if (stopped) return;
      setDenied(!granted);
      if (!granted) return;
      const s = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: SEND_EVERY_MS, distanceInterval: 5 },
        ({ coords }) => {
          const point = { lat: coords.latitude, lng: coords.longitude };
          last = { point, at: Date.now() };
          setHere(point);
          if (share && Date.now() - lastSent >= SEND_EVERY_MS) send(point);
        },
      );
      if (stopped) s.remove();
      else sub = s;
    })().catch(() => setDenied(true));
    return () => { stopped = true; clearInterval(still); sub?.remove(); };
  }, [active, share]);

  return { here, denied };
}
