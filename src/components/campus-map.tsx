import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import type { MapProps, Marker as Pin } from './map-types';
import { Icon, RoadCredit, RoundButton, T } from './ui';
import { distanceKm } from '@/lib/format';
import { useTheme } from '@/lib/theme';
import type { Point } from '@/lib/types';

const at = (p: Point) => ({ latitude: p.lat, longitude: p.lng });

/** Android always shows Google Maps. An iPhone does in our own build with a Google key (see app.config.js), and Apple Maps otherwise. */
const PROVIDER = Platform.OS === 'ios' && Constants.expoConfig?.extra?.googleMapsOnIphone && !isRunningInExpoGo() ? PROVIDER_GOOGLE : undefined;

/** Google Maps colours for dark mode. Apple Maps has its own. */
const DARK_MAP = [
  { elementType: 'geometry', stylers: [{ color: '#1E1F23' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#A4A6AF' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#141518' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#303239' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#1D3225' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#101A24' }] },
];

const GLIDE_MS = 1000;
/** Further than this in one step is a new place, not a ride. */
const JUMP_KM = 0.5;
/** Moves a pin smoothly from its last place to the new one. */
function useGlide({ lat, lng }: Point): Point {
  const [shown, setShown] = useState<Point>({ lat, lng });
  const last = useRef(shown);
  useEffect(() => {
    const from = last.current;
    const to = { lat, lng };
    const far = distanceKm(from, to) > JUMP_KM;
    const start = Date.now();
    const t = setInterval(() => {
      const part = far ? 1 : Math.min(1, (Date.now() - start) / GLIDE_MS);
      last.current = { lat: from.lat + (to.lat - from.lat) * part, lng: from.lng + (to.lng - from.lng) * part };
      setShown(last.current);
      if (part === 1) clearInterval(t);
    }, 66);
    return () => clearInterval(t);
  }, [lat, lng]);
  return shown;
}

function MapPin({ pin: m }: { pin: Pin }) {
  const { color } = useTheme();
  const place = useGlide(m);
  const [bg, tone] = m.kind === 'rider' ? [color.orange, color.onOrange] : m.kind === 'person' ? [color.peach, color.ink] : [color.ink, color.white];
  return (
    <Marker coordinate={at(place)} title={m.label} anchor={{ x: 0.5, y: 0.5 }} zIndex={m.kind === 'rider' ? 3 : m.kind === 'person' ? 2 : 1}>
      <View style={{ alignItems: 'center' }}>
        <View style={{ width: 42, height: 42, borderRadius: 21, borderWidth: 3, borderColor: color.white, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={m.kind === 'rider' ? 'bike' : m.kind === 'person' ? 'user' : m.kind} size={20} tone={tone} />
        </View>
        {(m.kind !== 'rider' || m.named) && <T size={13} weight={700}>{m.label}</T>}
      </View>
    </Marker>
  );
}

/** At least about 300 m across, so the map doesn't zoom into the ground when two places are close. */
const SPREAD = 0.0014;
const roomy = (list: Point[]) => {
  const middle = (v: number[]) => (Math.min(...v) + Math.max(...v)) / 2;
  const [lat, lng] = [middle(list.map((p) => p.lat)), middle(list.map((p) => p.lng))];
  return [...list, { lat: lat - SPREAD, lng: lng - SPREAD }, { lat: lat + SPREAD, lng: lng + SPREAD }];
};

export function CampusMap({ markers, line, dashed, track }: MapProps) {
  const { color, isDark } = useTheme();
  const map = useRef<MapView>(null);
  const moving = markers.filter((m) => m.kind === 'rider' || m.kind === 'person');
  // Zoom again when the places change. Only a map that tracks also does it as the rider moves, about every 10 m.
  const places = markers.map((m) => (moving.includes(m) ? m.id : `${m.lat},${m.lng}`)).join('|');
  const steps = track ? moving.map((m) => `${m.lat.toFixed(4)},${m.lng.toFixed(4)}`).join('|') : '';
  /** The places on the map when someone moved it by hand. It stays where they put it until those change. */
  const [movedAt, setMovedAt] = useState<string | null>(null);
  const moved = movedAt === places;
  const latest = useRef<Point[]>([]);
  useEffect(() => { latest.current = track && line ? [...moving, ...line] : [...markers, ...(line ?? [])]; });
  const fit = () => {
    if (latest.current.length > 1) map.current?.fitToCoordinates(roomy(latest.current).map(at), { edgePadding: { top: 130, right: 60, bottom: 70, left: 60 }, animated: true });
    else if (latest.current.length) map.current?.animateToRegion({ ...at(latest.current[0]), latitudeDelta: 0.008, longitudeDelta: 0.008 });
  };
  useEffect(() => { if (!moved && latest.current.length > 1) fit(); }, [places, steps, moved]);
  const first = markers[0];
  return (
    <>
    <MapView ref={map} provider={PROVIDER} style={StyleSheet.absoluteFill} onMapReady={fit} toolbarEnabled={false} pitchEnabled={false}
      onPanDrag={() => { if (!moved) setMovedAt(places); }} onRegionChangeComplete={(_, by) => { if (by?.isGesture && !moved) setMovedAt(places); }}
      userInterfaceStyle={isDark ? 'dark' : 'light'} customMapStyle={isDark ? DARK_MAP : []}
      initialRegion={first ? { ...at(first), latitudeDelta: 0.008, longitudeDelta: 0.008 } : undefined}>
      {line && line.length > 1 && <Polyline coordinates={line.map(at)} strokeColor={color.ink} strokeWidth={5} lineDashPattern={dashed ? [10, 8] : undefined} />}
      {markers.map((m) => <MapPin key={m.id} pin={m} />)}
    </MapView>
    {moved && <View style={{ position: 'absolute', right: 12, bottom: 60 }}><RoundButton icon="focus" label="Back to the trip" onPress={() => { setMovedAt(null); fit(); }} /></View>}
    {line && !dashed && <RoadCredit />}
    </>
  );
}
