import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { call } from './supabase';
import type { Point } from './types';

const SEND_EVERY_MS = 5000;
/** The map on this phone moves more often than the place is sent. */
const LOOK_EVERY_MS = 2000;
/** Someone who stands still gives no new positions, so the last one is sent again before the other person's map drops them. */
const STILL_HERE_MS = 30000;
const TOO_OLD_MS = 300000;

/** Asked when a rider goes online, so the question never covers a new order. */
export const askForLocation = () => Location.requestForegroundPermissionsAsync().catch(() => {});

/** While `active`, follows this phone. While `share` too, `send` gets its place every few seconds. */
function usePhonePlace(active: boolean, share: boolean, send: (at: Point) => void) {
  const [here, setHere] = useState<Point | null>(null);
  const [denied, setDenied] = useState(false);
  const sender = useRef(send);
  useEffect(() => { sender.current = send; });

  // An old position would give wrong minutes for the next order.
  useEffect(() => (active ? () => setHere(null) : undefined), [active]);
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let sub: Location.LocationSubscription | undefined;
    let lastSent = 0;
    let last: { point: Point; at: number } | null = null;
    const pass = (point: Point) => { lastSent = Date.now(); sender.current(point); };
    const still = setInterval(() => {
      if (share && last && Date.now() - lastSent >= STILL_HERE_MS && Date.now() - last.at < TOO_OLD_MS) pass(last.point);
    }, 5000);
    (async () => {
      const { granted } = await Location.requestForegroundPermissionsAsync();
      if (stopped) return;
      setDenied(!granted);
      if (!granted) return;
      const s = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: LOOK_EVERY_MS, distanceInterval: 5 },
        ({ coords }) => {
          if (stopped) return;
          const point = { lat: coords.latitude, lng: coords.longitude };
          last = { point, at: Date.now() };
          setHere(point);
          if (share && Date.now() - lastSent >= SEND_EVERY_MS) pass(point);
        },
      );
      if (stopped) s.remove();
      else sub = s;
    })().catch(() => setDenied(true));
    return () => { stopped = true; clearInterval(still); sub?.remove(); };
  }, [active, share]);

  return { here, denied };
}

/** Follows a rider's phone. While `share`, the customer and the laundry can see them. `arrivals` gives the minutes left to each stop. */
export function useRiderLocation(active: boolean, share: boolean, arrivals: (at: Point) => Record<string, number>) {
  return usePhonePlace(active, share, (point) => {
    call('report_location', { p_lat: point.lat, p_lng: point.lng, p_minutes: arrivals(point) }).catch(() => {}); // the next position tries again
  });
}

/** While `on`, shows a customer to the rider who is coming to them. `far` means they are too far from the pickup place to be shown. */
export function useShowMe(order: string, on: boolean) {
  const [far, setFar] = useState(false);
  const live = useRef(false);
  const hide = () => { call('hide_me_from_rider', { p_order: order }).catch(() => {}); };
  const hider = useRef(hide);
  useEffect(() => { hider.current = hide; });
  // Stops when they switch it off, and when they leave the page.
  useEffect(() => {
    if (!on) return;
    live.current = true;
    return () => { live.current = false; hider.current(); };
  }, [on]);
  const place = usePhonePlace(on, on, (point) => {
    call<string>('show_me_to_rider', { p_order: order, p_lat: point.lat, p_lng: point.lng })
      .then((answer) => { if (live.current) setFar(answer === 'far'); else hider.current(); }) // switched off while this was on its way
      .catch(() => {});
  });
  return { ...place, far: on && far };
}
