import { useEffect, useRef, useState } from 'react';
import type { MapProps } from './map-types';
import { lookAhead } from '@/lib/roads';
import type { Point } from '@/lib/types';

/** What the map should show: all these places, or close up on a rider. No `heading` means keep the last one. */
export type MapView = { points: Point[] } | { center: Point; heading: number | null };

/** At least about 300 m across, so the map doesn't zoom into the ground when two places are close. */
const SPREAD = 0.0014;
const roomy = (list: Point[]) => {
  if (list.length < 2) return list;
  const middle = (v: number[]) => (Math.min(...v) + Math.max(...v)) / 2;
  const [lat, lng] = [middle(list.map((p) => p.lat)), middle(list.map((p) => p.lng))];
  return [...list, { lat: lat - SPREAD, lng: lng - SPREAD }, { lat: lat + SPREAD, lng: lng + SPREAD }];
};

/** Decides where each map looks, and calls `show` when that changes. `ready` goes up each time the map starts. */
export function useMapView({ markers, line, track, follow }: MapProps, ready: number, show: (view: MapView) => void) {
  const moving = markers.filter((m) => m.kind === 'rider' || m.kind === 'person');
  const rider = follow ? markers.find((m) => m.kind === 'rider') : undefined;
  // Look again when the places change. A map that tracks also does it as the rider moves, about every 10 m, and one that follows every metre.
  const places = [rider ? 'follow' : 'all', ...markers.map((m) => (moving.includes(m) ? m.id : `${m.lat},${m.lng}`))].join('|');
  const near = (p: Point, digits: number) => `${p.lat.toFixed(digits)},${p.lng.toFixed(digits)}`;
  const steps = rider ? near(rider, 5) : track ? moving.map((m) => near(m, 4)).join('|') : '';
  /** The places on the map when someone moved it by hand. It stays where they put it until those change. */
  const [movedAt, setMovedAt] = useState<string | null>(null);
  const moved = movedAt === places;

  const latest = useRef<() => void>(() => {});
  useEffect(() => {
    latest.current = () => {
      if (rider) show(lookAhead(line?.length ? line : [rider]));
      else show({ points: roomy(track && line ? [...moving, ...line] : [...markers, ...(line ?? [])]) });
    };
  });
  useEffect(() => { if (ready && !moved) latest.current(); }, [ready, places, steps, moved]);
  return { moved, onMoved: () => { if (!moved) setMovedAt(places); }, goBack: () => setMovedAt(null) };
}
