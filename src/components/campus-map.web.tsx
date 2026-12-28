import { View } from 'react-native';
import type { MapProps } from './map-types';
import { Icon, RoadCredit, T } from './ui';
import { useColor } from '@/lib/theme';

/** The phone app uses a real map. This plain version is only for previewing the app in a browser. */
export function CampusMap({ markers, line, dashed }: MapProps) {
  const color = useColor();
  const all = [...markers, ...(line ?? [])];
  const lats = all.map((p) => p.lat);
  const lngs = all.map((p) => p.lng);
  const at = (p: { lat: number; lng: number }) => {
    const span = (v: number, list: number[]) => { const min = Math.min(...list); const d = Math.max(...list) - min; return d ? (v - min) / d : 0.5; };
    return { x: 20 + span(p.lng, lngs) * 60, y: 80 - span(p.lat, lats) * 50 };
  };
  const path = line?.map(at);
  return (
    <View style={{ flex: 1, backgroundColor: color.ground, overflow: 'hidden' }}>
      {[12, 34, 56, 78].map((p) => <View key={p} style={{ position: 'absolute', left: 0, right: 0, top: `${p}%`, height: 14, backgroundColor: color.tile }} />)}
      {[15, 45, 75].map((p) => <View key={p} style={{ position: 'absolute', top: 0, bottom: 0, left: `${p}%`, width: 14, backgroundColor: color.tile }} />)}
      {path && <svg style={{ position: 'absolute', inset: 0 }} width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points={path.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={color.ink} strokeWidth={5} vectorEffect="non-scaling-stroke" strokeDasharray={dashed ? '10 8' : undefined} /></svg>}
      {markers.map((m) => {
        const p = at(m);
        return (
          <View key={m.id} style={{ position: 'absolute', left: `${p.x}%`, top: `${p.y}%`, width: 120, marginLeft: -60, marginTop: -21, alignItems: 'center' }}>
            <View style={{ width: 42, height: 42, borderRadius: 21, borderWidth: 3, borderColor: color.white, backgroundColor: m.kind === 'rider' ? color.orange : m.kind === 'person' ? color.peach : color.ink, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={m.kind === 'rider' ? 'bike' : m.kind === 'person' ? 'user' : m.kind} size={20} tone={m.kind === 'rider' ? color.onOrange : m.kind === 'person' ? color.ink : color.white} />
            </View>
            {(m.kind !== 'rider' || m.named) && <T size={14} weight={700}>{m.label}</T>}
          </View>
        );
      })}
      {line && !dashed && <RoadCredit />}
    </View>
  );
}
