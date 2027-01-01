import { useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { GLIDE_MS, PinFace, useGlide, VehicleFace } from './map-pin';
import type { MapProps, Marker as Pin } from './map-types';
import { DARK_MAP, LIGHT_MAP, useMapView } from './map-view';
import { RoadCredit, RoundButton, T } from './ui';
import { isGoogleOnIphone } from '@/lib/google-map';
import { useTheme } from '@/lib/theme';
import type { Point } from '@/lib/types';

const at = (p: Point) => ({ latitude: p.lat, longitude: p.lng });

/** Android always shows Google Maps. */
const PROVIDER = isGoogleOnIphone ? PROVIDER_GOOGLE : undefined;

/** How much of the map's lower edge the panel covers. Google's name must stay above it. */
const COVERED = 24;

/** Google can turn a pin by itself, together with the map. Apple Maps can't, so there the picture is drawn turned. */
const TURNS = Platform.OS === 'android' || PROVIDER === PROVIDER_GOOGLE;

function MapPin({ pin: m, line, walks, mapTurn }: { pin: Pin; line?: Point[]; walks?: [Point, Point][]; mapTurn: number }) {
  const place = useGlide(m, line, walks);
  if (m.kind === 'rider' && TURNS) return (
    <>
      <Marker coordinate={at(place)} title={m.label} anchor={{ x: 0.5, y: 0.5 }} flat rotation={place.turn} zIndex={3}><VehicleFace pin={m} /></Marker>
      {m.named && <Marker coordinate={at(place)} anchor={{ x: 0.5, y: -1 }} zIndex={3}><T size={13} weight={700} style={{ paddingHorizontal: 4 }}>{m.label}</T></Marker>}
    </>
  );
  return (
    <Marker coordinate={at(place)} title={m.label} anchor={{ x: 0.5, y: 0.5 }} zIndex={m.kind === 'rider' ? 3 : m.kind === 'person' ? 2 : 1}>
      <PinFace pin={m} turn={place.turn - mapTurn} />
    </Marker>
  );
}

/** The phone's own map: Google Maps on Android. */
export function PhoneMap(props: MapProps) {
  const { markers, line, walks, still } = props;
  const { color, isDark } = useTheme();
  const map = useRef<MapView>(null);
  const [ready, setReady] = useState(0);
  const turned = useRef(false);
  /** Google stops with an error when the space kept free is bigger than the map. */
  const tall = useRef(400);
  /** Which way is up on the map. Riders are drawn turned against it. */
  const [mapTurn, setMapTurn] = useState(0);
  const { moved, onMoved, goBack } = useMapView(props, ready, (view) => {
    if ('center' in view) {
      turned.current = true;
      if (view.heading !== null) setMapTurn(view.heading);
      // Google uses `zoom` and Apple uses `altitude`.
      map.current?.animateCamera({ center: at(view.center), zoom: 17, altitude: 900, pitch: 0, ...(view.heading !== null && { heading: view.heading }) }, { duration: GLIDE_MS });
      return;
    }
    if (turned.current) { turned.current = false; map.current?.setCamera({ heading: 0, pitch: 0 }); setMapTurn(0); }
    const [first] = view.points;
    if (view.points.length > 1) map.current?.fitToCoordinates(view.points.map(at), { edgePadding: { top: Math.max(20, Math.min(190, tall.current - 200)), right: 90, bottom: Math.min(70, tall.current / 4), left: 90 }, animated: true });
    else if (first) map.current?.animateToRegion({ ...at(first), latitudeDelta: 0.008, longitudeDelta: 0.008 });
  });
  const first = markers[0];
  return (
    <>
      <View style={StyleSheet.absoluteFill} pointerEvents={still ? 'none' : 'auto'} onLayout={(e) => { tall.current = e.nativeEvent.layout.height; }}>
        <MapView ref={map} provider={PROVIDER} style={StyleSheet.absoluteFill} onMapReady={() => setReady((n) => n + 1)} toolbarEnabled={false} showsCompass={false} pitchEnabled={false} rotateEnabled={false}
          mapPadding={{ top: 0, right: 0, left: 0, bottom: still ? 0 : COVERED }}
          onPanDrag={onMoved} onRegionChangeComplete={(_, by) => { if (by?.isGesture) onMoved(); }}
          userInterfaceStyle={isDark ? 'dark' : 'light'} customMapStyle={isDark ? DARK_MAP : LIGHT_MAP}
          initialRegion={first ? { ...at(first), latitudeDelta: 0.008, longitudeDelta: 0.008 } : undefined}>
          {line && line.length > 1 && <Polyline coordinates={line.map(at)} strokeColor={color.sheet} strokeWidth={11} lineCap="round" lineJoin="round" zIndex={1} />}
          {line && line.length > 1 && <Polyline coordinates={line.map(at)} strokeColor={color.orange} strokeWidth={7} lineCap="round" lineJoin="round" zIndex={2} />}
          {walks?.map((w, i) => <Polyline key={`walk-${i}`} coordinates={w.map(at)} strokeColor={color.ink} strokeWidth={5} lineCap="round" zIndex={2} lineDashPattern={[1, 10]} />)}
          {markers.map((m) => <MapPin key={m.id} pin={m} line={line} walks={walks} mapTurn={mapTurn} />)}
        </MapView>
      </View>
      {moved && <View style={{ position: 'absolute', right: 12, bottom: 60 }}><RoundButton dark icon="focus" label="Back to the trip" onPress={goBack} /></View>}
      {line && line.length > 1 && !props.google && <RoadCredit />}
    </>
  );
}
