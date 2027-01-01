import { useEffect, useRef, useState } from 'react';
import type { MapProps } from './map-types';
import { lookAhead } from '@/lib/roads';
import type { Point } from '@/lib/types';

/** What the map should show: all these places, or close up on a rider. No `heading` means keep the last one. */
export type MapView = { points: Point[] } | { center: Point; heading: number | null };

/** Google Maps colours: pale ground and white roads, so the route stands out. Apple Maps has its own. */
export const LIGHT_MAP = [
  { elementType: 'geometry', stylers: [{ color: '#EEF0F3' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#6B7280' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#FFFFFF' }] },
  { featureType: 'landscape.man_made', elementType: 'geometry', stylers: [{ color: '#E6E8EC' }] },
  { featureType: 'road', elementType: 'geometry.fill', stylers: [{ color: '#FFFFFF' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#DADDE3' }] },
  { featureType: 'road.highway', elementType: 'geometry.fill', stylers: [{ color: '#D5DAE3' }] },
  { featureType: 'poi', elementType: 'labels.icon', stylers: [{ saturation: -60 }, { lightness: 15 }] },
  { featureType: 'poi.business', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#C6EFD3' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#B9DDF3' }] },
];
/** The same for dark mode. */
export const DARK_MAP = [
  { elementType: 'geometry', stylers: [{ color: '#1E1F23' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#A4A6AF' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#141518' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#303239' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#1D3225' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#101A24' }] },
];

/** At least about 300 m across, so the map doesn't zoom into the ground when two places are close. */
const SPREAD = 0.0014;
const roomy = (list: Point[]) => {
  if (list.length < 2) return list;
  const middle = (v: number[]) => (Math.min(...v) + Math.max(...v)) / 2;
  const [lat, lng] = [middle(list.map((p) => p.lat)), middle(list.map((p) => p.lng))];
  return [...list, { lat: lat - SPREAD, lng: lng - SPREAD }, { lat: lat + SPREAD, lng: lng + SPREAD }];
};

const BACK_MS = 10000;
/** The way ahead of a rider, or only where they are if the way on this map is not theirs. */
export function wayFrom(m: Point, line?: Point[], walks?: [Point, Point][]): Point[] {
  const here = (p?: Point) => p && p.lat === m.lat && p.lng === m.lng;
  if (here(line?.[0])) return line!;
  if (here(walks?.[0]?.[0])) return line?.length ? [walks![0][0], ...line] : walks![0];
  return [m];
}

/** Decides where each map looks, and calls `show` when that changes. `ready` goes up each time the map starts. */
export function useMapView({ markers, line, walks, track, follow }: MapProps, ready: number, show: (view: MapView) => void) {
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
      const way = [...(line ?? []), ...(walks ?? []).flat()];
      if (rider) show(lookAhead(wayFrom(rider, line, walks)));
      else show({ points: roomy(track && way.length ? [...moving, ...way] : [...markers, ...way]) });
    };
  });
  useEffect(() => { if (ready && !moved) latest.current(); }, [ready, places, steps, moved]);
  // A rider's hands are busy, so a map that rides along comes back by itself.
  const riding = Boolean(rider);
  useEffect(() => {
    if (!moved || !riding) return;
    const t = setTimeout(() => setMovedAt(null), BACK_MS);
    return () => clearTimeout(t);
  }, [moved, riding]);
  return { moved, onMoved: () => { if (!moved) setMovedAt(places); }, goBack: () => setMovedAt(null) };
}
