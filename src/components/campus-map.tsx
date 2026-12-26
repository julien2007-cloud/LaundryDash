import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';
import type { MapProps } from './map-types';
import { Icon, RoadCredit, T } from './ui';
import { useTheme } from '@/lib/theme';

const at = (p: { lat: number; lng: number }) => ({ latitude: p.lat, longitude: p.lng });

/** Google Maps colours for dark mode. Apple Maps has its own. */
const DARK_MAP = [
  { elementType: 'geometry', stylers: [{ color: '#1E1F23' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#A4A6AF' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#141518' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#303239' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#1D3225' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#101A24' }] },
];

export function CampusMap({ markers, line, dashed }: MapProps) {
  const { color, isDark } = useTheme();
  const map = useRef<MapView>(null);
  // Zoom again when the places change, not on every step the rider takes.
  const places = markers.map((m) => (m.kind === 'rider' ? 'rider' : `${m.lat},${m.lng}`)).join('|');
  const latest = useRef(markers.map(at));
  useEffect(() => { latest.current = [...markers, ...(line ?? [])].map(at); });
  const fit = () => {
    if (latest.current.length > 1) map.current?.fitToCoordinates(latest.current, { edgePadding: { top: 130, right: 60, bottom: 70, left: 60 }, animated: true });
  };
  useEffect(fit, [places]);
  const first = markers[0];
  return (
    <>
    <MapView ref={map} style={StyleSheet.absoluteFill} onMapReady={fit} toolbarEnabled={false} pitchEnabled={false}
      userInterfaceStyle={isDark ? 'dark' : 'light'} customMapStyle={isDark ? DARK_MAP : []}
      initialRegion={first ? { ...at(first), latitudeDelta: 0.008, longitudeDelta: 0.008 } : undefined}>
      {line && line.length > 1 && <Polyline coordinates={line.map(at)} strokeColor={color.ink} strokeWidth={5} lineDashPattern={dashed ? [10, 8] : undefined} />}
      {markers.map((m) => (
        <Marker key={m.id} coordinate={at(m)} title={m.label} anchor={{ x: 0.5, y: 0.5 }}>
          <View style={{ alignItems: 'center' }}>
            <View style={{ width: 42, height: 42, borderRadius: 21, borderWidth: 3, borderColor: color.white, backgroundColor: m.kind === 'rider' ? color.orange : color.ink, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={m.kind === 'rider' ? 'bike' : m.kind} size={20} tone={m.kind === 'rider' ? color.onOrange : color.white} />
            </View>
            {(m.kind !== 'rider' || m.named) && <T size={13} weight={700}>{m.label}</T>}
          </View>
        </Marker>
      ))}
    </MapView>
    {line && !dashed && <RoadCredit />}
    </>
  );
}
