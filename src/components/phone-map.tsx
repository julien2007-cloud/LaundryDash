import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import type { MapProps, Marker as Pin } from './map-types';
import { useMapView } from './map-view';
import { Icon, RoadCredit, RoundButton, T } from './ui';
import { distanceKm } from '@/lib/format';
import { useTheme } from '@/lib/theme';
import type { Point } from '@/lib/types';

const at = (p: Point) => ({ latitude: p.lat, longitude: p.lng });

/** Android always shows Google Maps. An iPhone does in our own build with a Google key, and Apple Maps otherwise. */
const PROVIDER = Platform.OS === 'ios' && Constants.expoConfig?.extra?.googleMaps?.ios && !isRunningInExpoGo() ? PROVIDER_GOOGLE : undefined;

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
    if (from.lat === lat && from.lng === lng) return;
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

/** The phone's own map: Google Maps on Android. Roads and minutes still come from the app, so Google charges nothing for them. */
export function PhoneMap(props: MapProps) {
  const { markers, line, dashed, still } = props;
  const { color, isDark } = useTheme();
  const map = useRef<MapView>(null);
  const [ready, setReady] = useState(0);
  const turned = useRef(false);
  const { moved, onMoved, goBack } = useMapView(props, ready, (view) => {
    if ('center' in view) {
      turned.current = true;
      // Google uses `zoom` and Apple uses `altitude`.
      map.current?.animateCamera({ center: at(view.center), zoom: 17, altitude: 900, pitch: 0, ...(view.heading !== null && { heading: view.heading }) }, { duration: GLIDE_MS });
      return;
    }
    if (turned.current) { turned.current = false; map.current?.setCamera({ heading: 0, pitch: 0 }); }
    const [first] = view.points;
    if (view.points.length > 1) map.current?.fitToCoordinates(view.points.map(at), { edgePadding: { top: 130, right: 60, bottom: 70, left: 60 }, animated: true });
    else if (first) map.current?.animateToRegion({ ...at(first), latitudeDelta: 0.008, longitudeDelta: 0.008 });
  });
  const first = markers[0];
  return (
    <>
      <View style={StyleSheet.absoluteFill} pointerEvents={still ? 'none' : 'auto'}>
        <MapView ref={map} provider={PROVIDER} style={StyleSheet.absoluteFill} onMapReady={() => setReady((n) => n + 1)} toolbarEnabled={false} pitchEnabled={false} rotateEnabled={false}
          onPanDrag={onMoved} onRegionChangeComplete={(_, by) => { if (by?.isGesture) onMoved(); }}
          userInterfaceStyle={isDark ? 'dark' : 'light'} customMapStyle={isDark ? DARK_MAP : []}
          initialRegion={first ? { ...at(first), latitudeDelta: 0.008, longitudeDelta: 0.008 } : undefined}>
          {line && line.length > 1 && <Polyline coordinates={line.map(at)} strokeColor={color.ink} strokeWidth={5} lineDashPattern={dashed ? [10, 8] : undefined} />}
          {markers.map((m) => <MapPin key={m.id} pin={m} />)}
        </MapView>
      </View>
      {moved && <View style={{ position: 'absolute', right: 12, bottom: 60 }}><RoundButton icon="focus" label="Back to the trip" onPress={goBack} /></View>}
      {line && line.length > 1 && !dashed && <RoadCredit />}
    </>
  );
}
