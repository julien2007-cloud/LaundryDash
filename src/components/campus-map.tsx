import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ICONS } from './drawings';
import { MapFrame, type MapFrameRef } from './map-frame';
import type { MapProps } from './map-types';
import { P, RoundButton } from './ui';
import { useTheme } from '@/lib/theme';
import type { Point } from '@/lib/types';

const at = (p: Point): [number, number] => [p.lng, p.lat];

/** At least about 300 m across, so the map doesn't zoom into the ground when two places are close. */
const SPREAD = 0.0014;
const roomy = (list: Point[]) => {
  const middle = (v: number[]) => (Math.min(...v) + Math.max(...v)) / 2;
  const [lat, lng] = [middle(list.map((p) => p.lat)), middle(list.map((p) => p.lng))];
  return [...list, { lat: lat - SPREAD, lng: lng - SPREAD }, { lat: lat + SPREAD, lng: lng + SPREAD }];
};

/** A free OpenStreetMap map, the same on Android and iPhone. See map-page.ts. */
export function CampusMap({ markers, line, dashed, track, still }: MapProps) {
  const { color, isDark } = useTheme();
  const frame = useRef<MapFrameRef>(null);
  /** Goes up each time the page starts, so everything is drawn again if the phone restarted it. */
  const [ready, setReady] = useState(0);
  const [broken, setBroken] = useState(false);
  const moving = markers.filter((m) => m.kind === 'rider' || m.kind === 'person');
  // Zoom again when the places change. Only a map that tracks also does it as the rider moves, about every 10 m.
  const places = markers.map((m) => (moving.includes(m) ? m.id : `${m.lat},${m.lng}`)).join('|');
  const steps = track ? moving.map((m) => `${m.lat.toFixed(4)},${m.lng.toFixed(4)}`).join('|') : '';
  /** The places on the map when someone moved it by hand. It stays where they put it until those change. */
  const [movedAt, setMovedAt] = useState<string | null>(null);
  const moved = movedAt === places;

  const page = JSON.stringify({
    dark: isDark,
    color: { ground: color.ground, ink: color.ink, muted: color.muted, sheet: color.sheet, ring: color.white },
    line: line && line.length > 1 ? line.map(at) : [],
    dashed: Boolean(dashed),
    pins: markers.map((m) => {
      const [bg, tone, top] = m.kind === 'rider' ? [color.orange, color.onOrange, 3] : m.kind === 'person' ? [color.peach, color.ink, 2] : [color.ink, color.white, 1];
      const icon = ICONS[m.kind === 'rider' ? 'bike' : m.kind === 'person' ? 'user' : m.kind];
      const svg = `<svg viewBox="0 0 24 24" fill="none" stroke="${tone}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icon}</svg>`;
      return { id: m.id, lat: m.lat, lng: m.lng, label: m.label, named: m.kind !== 'rider' || Boolean(m.named), svg, bg, top };
    }),
  });
  useEffect(() => { if (ready) frame.current?.call('draw', JSON.parse(page)); }, [ready, page]);

  const latest = useRef<Point[]>([]);
  useEffect(() => { latest.current = track && line ? [...moving, ...line] : [...markers, ...(line ?? [])]; });
  useEffect(() => {
    if (ready && !moved) frame.current?.call('fit', (latest.current.length > 1 ? roomy(latest.current) : latest.current).map(at));
  }, [ready, places, steps, moved]);

  return (
    <>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: color.ground }]} pointerEvents={still ? 'none' : 'auto'}>
        {broken
          ? <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}><P>The map can’t open on this phone.</P></View>
          : <MapFrame ref={frame} onMessage={(m) => { if (m === 'ready') setReady((n) => n + 1); else if (m === 'moved') setMovedAt(places); else setBroken(true); }} />}
      </View>
      {moved && <View style={{ position: 'absolute', right: 12, bottom: 60 }}><RoundButton icon="focus" label="Back to the trip" onPress={() => setMovedAt(null)} /></View>}
    </>
  );
}
