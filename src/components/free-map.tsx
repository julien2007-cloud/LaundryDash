import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ICONS } from './drawings';
import { MapFrame, type MapFrameRef } from './map-frame';
import type { MapProps } from './map-types';
import { useMapView } from './map-view';
import { P, RoundButton } from './ui';
import { useTheme } from '@/lib/theme';
import type { Point } from '@/lib/types';

const at = (p: Point): [number, number] => [p.lng, p.lat];

/** A free OpenStreetMap map, the same on Android and iPhone. See map-page.ts. */
export function FreeMap(props: MapProps) {
  const { markers, line, dashed, still } = props;
  const { color, isDark } = useTheme();
  const frame = useRef<MapFrameRef>(null);
  /** Goes up each time the page starts, so everything is drawn again if the phone restarted it. */
  const [ready, setReady] = useState(0);
  const [broken, setBroken] = useState(false);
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

  const { moved, onMoved, goBack } = useMapView(props, ready, (view) => {
    if ('center' in view) frame.current?.call('follow', at(view.center), view.heading);
    else frame.current?.call('fit', view.points.map(at));
  });

  return (
    <>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: color.ground }]} pointerEvents={still ? 'none' : 'auto'}>
        {broken
          ? <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}><P>The map can’t open on this phone.</P></View>
          : <MapFrame ref={frame} onMessage={(m) => { if (m === 'ready') setReady((n) => n + 1); else if (m === 'moved') onMoved(); else setBroken(true); }} />}
      </View>
      {moved && <View style={{ position: 'absolute', right: 12, bottom: 60 }}><RoundButton icon="focus" label="Back to the trip" onPress={goBack} /></View>}
    </>
  );
}
