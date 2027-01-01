import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { VEHICLES_FROM_ABOVE } from './drawings';
import type { Marker } from './map-types';
import { wayFrom } from './map-view';
import { Icon, T } from './ui';
import { distanceKm } from '@/lib/format';
import { bearing, lookAhead } from '@/lib/roads';
import { useColor } from '@/lib/theme';
import type { Point } from '@/lib/types';

/** How long a pin takes to reach a new place. */
export const GLIDE_MS = 1000;
/** Further than this in one step is a new place, not a ride. */
const JUMP_KM = 0.5;
/** A phone's place wobbles by a few metres when it stands still. That is not a turn. */
const WOBBLE_KM = 0.008;

/** Which way a rider goes, if the way on the map starts at them. */
const wayAhead = (m: Marker, line?: Point[], walks?: [Point, Point][]) => (m.kind === 'rider' ? lookAhead(wayFrom(m, line, walks)).heading : null);

/** Moves a pin smoothly from its last place to the new one, and turns it the way it goes. `turn` is in degrees from north. */
export function useGlide(m: Marker, line?: Point[], walks?: [Point, Point][]) {
  const { lat, lng } = m;
  const ahead = wayAhead(m, line, walks);
  const [shown, setShown] = useState({ lat, lng, turn: ahead ?? 0 });
  const last = useRef(shown);
  useEffect(() => {
    const from = last.current;
    const km = distanceKm(from, { lat, lng });
    const turn = ahead ?? (km > WOBBLE_KM ? bearing(from, { lat, lng }) : from.turn);
    if (from.lat === lat && from.lng === lng && from.turn === turn) return;
    const spin = ((turn - from.turn + 540) % 360) - 180; // the short way round
    const start = Date.now();
    const t = setInterval(() => {
      const part = km > JUMP_KM ? 1 : Math.min(1, (Date.now() - start) / GLIDE_MS);
      last.current = part === 1 ? { lat, lng, turn } : { lat: from.lat + (lat - from.lat) * part, lng: from.lng + (lng - from.lng) * part, turn: from.turn + spin * part };
      setShown(last.current);
      if (part === 1) clearInterval(t);
    }, 66);
    return () => clearInterval(t);
  }, [lat, lng, ahead]);
  return shown;
}

/** The same room above and below, so the middle of a pin is exactly on its place. */
const ROOM = 44;
/** A rider from above. `turn` is in degrees from the top of the screen. */
export const VehicleFace = ({ pin: m, turn = 0 }: { pin: Marker; turn?: number }) =>
  <View style={{ width: 60, height: 60, transform: [{ rotate: `${Math.round(turn)}deg` }] }}><SvgXml xml={`<svg viewBox="0 0 60 60">${VEHICLES_FROM_ABOVE[m.vehicle ?? 'motorbike']}</svg>`} width={60} height={60} /></View>;
/** A pin as it looks on the map. A place the rider is going to has its time and name in a box above it. */
export function PinFace({ pin: m, turn }: { pin: Marker; turn: number }) {
  const color = useColor();
  const rider = m.kind === 'rider';
  const person = m.kind === 'person';
  const face = person ? color.peach : m.note ? color.orange : color.ink;
  return (
    <View style={{ alignItems: 'center' }}>
      <View style={{ height: ROOM }}>
        {m.note && (
          <View style={{ flexDirection: 'row', height: 36, borderRadius: 12, overflow: 'hidden', backgroundColor: color.sheet, borderWidth: 1, borderColor: color.border }}>
            <View style={{ backgroundColor: color.ink, justifyContent: 'center', paddingHorizontal: 10 }}><T size={14} weight={700} tone={color.white} maxFontSizeMultiplier={1}>{m.note}</T></View>
            <View style={{ justifyContent: 'center', paddingHorizontal: 10, maxWidth: 170 }}><T size={14} weight={600} numberOfLines={1} maxFontSizeMultiplier={1}>{m.label}</T></View>
          </View>
        )}
      </View>
      {rider ? <VehicleFace pin={m} turn={turn} /> : (
        <View style={{ width: 38, height: 38, borderRadius: 19, borderWidth: 3, borderColor: '#FFFFFF', backgroundColor: face, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={person ? 'user' : m.kind === 'shop' ? 'shop' : 'home'} size={18} tone={person ? color.ink : m.note ? color.onOrange : color.white} />
        </View>
      )}
      <View style={{ height: ROOM }}>
        {!m.note && (!rider || m.named) && <T size={13} weight={700} numberOfLines={1} style={{ textShadowColor: color.sheet, textShadowRadius: 4, paddingHorizontal: 4 }}>{m.label}</T>}
      </View>
    </View>
  );
}
