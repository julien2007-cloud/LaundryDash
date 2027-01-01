/// <reference types="google.maps" />
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { StyleSheet, View } from 'react-native';
import { PinFace, useGlide } from './map-pin';
import type { MapProps, Marker } from './map-types';
import { DARK_MAP, LIGHT_MAP, useMapView } from './map-view';
import { NoMap, RoadCredit, RoundButton } from './ui';
import { useTheme } from '@/lib/theme';
import type { Point } from '@/lib/types';

/** Google needs another key for a browser than for a phone, because each kind is locked in its own way. See "Maps and routes" in the README. */
const KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_WEB_KEY?.trim();

type Page = { mapsReady?: () => void; gm_authFailure?: () => void };
let loading: Promise<void> | null = null;
/** Google calls this when it doesn't accept the key. */
let refused = false;
const onRefused = new Set<() => void>();
/** Adds Google's map code to the page, once. */
const load = (key: string) => (loading ??= new Promise<void>((ok, fail) => {
  const page = window as unknown as Page;
  page.mapsReady = () => { Promise.all([google.maps.importLibrary('core'), google.maps.importLibrary('maps')]).then(() => ok(), fail); };
  page.gm_authFailure = () => { refused = true; onRefused.forEach((tell) => tell()); };
  const script = document.createElement('script');
  script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=quarterly&loading=async&callback=mapsReady`;
  script.onerror = () => { loading = null; script.remove(); fail(new Error('No connection')); };
  document.head.append(script);
}));

/** One pin. Google moves the box it sits in, and React draws the pin inside. */
function WebPin({ map, pin: m, line, walks }: { map: google.maps.Map; pin: Marker; line?: Point[]; walks?: [Point, Point][] }) {
  const place = useGlide(m, line, walks);
  const [box] = useState(() => document.createElement('div'));
  const layer = useRef<google.maps.OverlayView | null>(null);
  const { lat, lng } = place;
  const now = useRef<Point>({ lat, lng });
  const top = m.kind === 'rider' ? '3' : m.kind === 'person' ? '2' : '1';
  useEffect(() => {
    const pin = layer.current = new google.maps.OverlayView();
    Object.assign(box.style, { position: 'absolute', transform: 'translate(-50%, -50%)', whiteSpace: 'nowrap', zIndex: top });
    pin.onAdd = () => { pin.getPanes()?.markerLayer.append(box); };
    pin.onRemove = () => box.remove();
    pin.draw = () => {
      const spot = pin.getProjection()?.fromLatLngToDivPixel(new google.maps.LatLng(now.current));
      if (spot) Object.assign(box.style, { left: `${spot.x}px`, top: `${spot.y}px` });
    };
    pin.setMap(map);
    return () => { pin.setMap(null); layer.current = null; };
  }, [map, box, top]);
  useEffect(() => { now.current = { lat, lng }; layer.current?.draw(); }, [lat, lng]);
  return createPortal(<PinFace pin={m} turn={place.turn} />, box);
}

/** The app in a browser. It shows Google Maps like the phones do, but north stays up. */
export function CampusMap(props: MapProps) {
  const { markers, line, walks, still } = props;
  const { color, isDark } = useTheme();
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const [ready, setReady] = useState(0);
  const [problem, setProblem] = useState<string | null>(KEY ? null : __DEV__ ? 'To see Google Maps in a browser, add EXPO_PUBLIC_GOOGLE_MAPS_WEB_KEY to .env.local.' : 'The map shows in the phone app.');

  const { moved, onMoved, goBack } = useMapView(props, ready, (view) => {
    if (!map) return;
    if ('center' in view) { map.setZoom(17); map.panTo(view.center); return; }
    const [first] = view.points;
    if (view.points.length > 1) {
      const bounds = new google.maps.LatLngBounds();
      view.points.forEach((p) => bounds.extend(p));
      // Room for the buttons above and for a place's time and name beside it. On a short map, less above.
      map.fitBounds(bounds, { top: Math.max(30, Math.min(170, (box.current?.clientHeight ?? 400) - 200)), right: 80, bottom: 60, left: 80 });
    } else if (first) { map.setZoom(16); map.setCenter(first); }
  });
  const byHand = useRef(onMoved);
  useEffect(() => { byHand.current = onMoved; });

  const start = useRef<Point>(markers[0] ?? { lat: 5.65, lng: -0.187 });
  useEffect(() => {
    const el = box.current;
    if (!KEY || !el) return;
    let open = true;
    const refuse = () => setProblem('Google didn’t accept the browser key. Check the key, what it is limited to, and billing.');
    const size = new ResizeObserver(() => setReady((n) => (n ? n + 1 : n)));
    const move = () => byHand.current();
    onRefused.add(refuse);
    load(KEY).then(() => {
      if (!open) return;
      if (refused) { refuse(); return; }
      const next = new google.maps.Map(el, { center: { lat: start.current.lat, lng: start.current.lng }, zoom: 16, disableDefaultUI: true, clickableIcons: false, keyboardShortcuts: false });
      next.addListener('dragstart', move);
      el.addEventListener('wheel', move, { passive: true });
      size.observe(el);
      setMap(next);
      setReady(1);
    }, () => { if (open) setProblem('The map couldn’t load. Check your internet.'); });
    return () => { open = false; onRefused.delete(refuse); size.disconnect(); el.removeEventListener('wheel', move); };
  }, []);
  useEffect(() => { map?.setOptions({ styles: isDark ? DARK_MAP : LIGHT_MAP, backgroundColor: color.ground, gestureHandling: still ? 'none' : 'greedy' }); }, [map, isDark, still, color.ground]);

  const way = JSON.stringify({ line: line && line.length > 1 ? line : [], walks: walks ?? [] });
  useEffect(() => {
    if (!map) return;
    const { line: path, walks: dots } = JSON.parse(way) as { line: Point[]; walks: [Point, Point][] };
    const dot = { path: 'M 0,0 0,0.01', strokeColor: color.ink, strokeOpacity: 1, strokeWeight: 6, scale: 1 };
    const lines = [
      ...(path.length ? [new google.maps.Polyline({ map, path, strokeColor: color.sheet, strokeWeight: 11, zIndex: 1 }), new google.maps.Polyline({ map, path, strokeColor: color.orange, strokeWeight: 7, zIndex: 2 })] : []),
      ...dots.map((walk) => new google.maps.Polyline({ map, path: walk, strokeOpacity: 0, zIndex: 2, icons: [{ icon: dot, offset: '0', repeat: '12px' }] })),
    ];
    return () => lines.forEach((l) => l.setMap(null));
  }, [map, way, color.ink, color.orange, color.sheet]);

  if (problem) return <NoMap>{problem}</NoMap>;
  return (
    <>
      {/* The panel covers the lower edge of the map, and Google's name must stay in sight. */}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: color.ground, bottom: still ? 0 : 24 }]}><div ref={box} style={{ width: '100%', height: '100%' }} /></View>
      {map && markers.map((m) => <WebPin key={m.id} map={map} pin={m} line={line} walks={walks} />)}
      {moved && <View style={{ position: 'absolute', right: 12, bottom: 60 }}><RoundButton dark icon="focus" label="Back to the trip" onPress={goBack} /></View>}
      {line && line.length > 1 && !props.google && <RoadCredit bottom={46} />}
    </>
  );
}
