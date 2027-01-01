import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { placePicker } from './exact-place';
import { distanceKm } from './format';
import { call } from './supabase';
import type { Point } from './types';

const SEND_EVERY_MS = 5000;
/** The map on this phone moves more often than the place is sent. */
const LOOK_EVERY_MS = 2000;
/** Less than this is the phone's own wobble, not a move. */
const MOVED_KM = 0.004;
/** The place of someone who stands still is sent again after this long, before the other person's map drops them. */
const STILL_HERE_MS = 30000;
/** Without a position we can trust for this long, the last one is not sent again. They may have moved on. */
const TOO_OLD_MS = 90000;
/** After this long without a position we can trust, the page says so. */
const WEAK_MS = 20000;

/** Asked when a rider goes online, so the question never covers a new order. */
export const askForLocation = () => Location.requestForegroundPermissionsAsync().catch(() => {});

export type Weak = 'rough' | 'signal';
/** While `active`, follows this phone. Only positions that are exact enough count. While `share` too, `send` gets its place every few seconds. */
function usePhonePlace(active: boolean, share: boolean, send: (at: Point) => void) {
  const [here, setHere] = useState<Point | null>(null);
  const [denied, setDenied] = useState(false);
  /** Why there is no exact place: the phone only gives a rough one, or the signal is bad here. */
  const [weak, setWeak] = useState<Weak | null>(null);
  const sender = useRef(send);
  useEffect(() => { sender.current = send; });

  // An old position would give wrong minutes for the next order.
  useEffect(() => (active ? () => { setHere(null); setWeak(null); } : undefined), [active]);
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let sub: Location.LocationSubscription | undefined;
    let lastSent = 0;
    let rough = false;
    let sent: Point | null = null;
    let shown: Point | null = null;
    let last: { point: Point; at: number } | null = null;
    /** When the phone began to look, after any question about permission. */
    let started = 0;
    const pass = (point: Point) => { lastSent = Date.now(); sent = point; sender.current(point); };
    const still = setInterval(() => {
      if (started && Date.now() - (last?.at ?? started) >= WEAK_MS) setWeak(rough ? 'rough' : 'signal');
      if (share && last && Date.now() - lastSent >= STILL_HERE_MS && Date.now() - last.at < TOO_OLD_MS) pass(last.point);
    }, 5000);
    (async () => {
      const { granted, android, ios } = await Location.requestForegroundPermissionsAsync();
      if (stopped) return;
      rough = android?.accuracy === 'coarse' || ios?.accuracy === 'reduced';
      setDenied(!granted);
      if (!granted) return;
      if (rough) setWeak('rough');
      started = Date.now();
      const isExact = placePicker(started);
      const s = await Location.watchPositionAsync(
        // Every position, also without a move: the next one is often more exact than the first.
        { accuracy: Location.Accuracy.BestForNavigation, timeInterval: LOOK_EVERY_MS, distanceInterval: 0 },
        ({ coords, timestamp }) => {
          const at = Date.now();
          const point = { lat: coords.latitude, lng: coords.longitude };
          if (stopped || !isExact({ ...point, accuracy: coords.accuracy, at, age: at - timestamp })) return;
          last = { point, at };
          setWeak(null);
          if (!shown || distanceKm(shown, point) >= MOVED_KM) { shown = point; setHere(point); }
          if (share && at - lastSent >= SEND_EVERY_MS && (!sent || distanceKm(sent, point) >= MOVED_KM)) pass(point);
        },
      );
      if (stopped) s.remove();
      else sub = s;
    })().catch(() => setDenied(true));
    return () => { stopped = true; clearInterval(still); sub?.remove(); };
  }, [active, share]);

  return { here, denied, weak };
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
