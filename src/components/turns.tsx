import * as Speech from 'expo-speech';
import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { Icon, RoundButton, T } from './ui';
import { distance } from '@/lib/format';
import { lineMetres, type Turn, type Way } from '@/lib/roads';

const ORDINAL = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];
const WORDS: Record<Turn['way'], string> = { left: 'Turn left', right: 'Turn right', keepLeft: 'Keep left', keepRight: 'Keep right', back: 'Turn around', round: 'At the roundabout', on: 'Go straight on' };
const what = (t: Turn) => t.text ?? (t.way === 'round' ? `${WORDS.round}, take the ${ORDINAL[t.exit ?? 1] ?? 'next'} exit` : WORDS[t.way]);
const ICON = { left: 'left', right: 'right', keepLeft: 'keepLeft', keepRight: 'keepRight', back: 'uturn', round: 'round', on: 'up', there: 'flag' } as const;

/** A rider this far from the road has to get to it first. */
const OFF_ROAD_M = 25;
/** This close, the rider is there. */
const THERE_M = 40;
/** The next thing to do on a way that starts at the rider, and how far it is. */
export function nextOn(way: Way, to: string): { icon: keyof typeof ICON; far: number; text: string; key: string } {
  const [lead] = way.walks;
  const [turn] = way.turns;
  if (way.minutes !== null && way.metres <= THERE_M) return { icon: 'there', far: 0, text: `You’re at ${to}`, key: 'there' };
  if (way.minutes === null && !way.line.length) return { icon: 'on', far: 0, text: 'Finding the shortest way', key: 'wait' };
  if (!way.line.length) return { icon: 'on', far: way.metres, text: `Go to ${to}`, key: 'go' };
  if (lead && lead[0] === way.start && lineMetres(lead) > OFF_ROAD_M) return { icon: 'on', far: lineMetres(lead), text: 'Go to the road', key: 'road' };
  if (!turn) return { icon: 'on', far: way.metres, text: `Go on to ${to}`, key: 'on' };
  const spot = way.line[turn.i];
  return { icon: turn.way, far: lineMetres(way.line.slice(0, turn.i + 1)), text: `${what(turn)}${turn.onto ? ` onto ${turn.onto}` : ''}`, key: `${spot.lat},${spot.lng}` };
}

/** When to say a turn: once a little before it, and once at it. */
const SOON_M = 220;
const NOW_M = 45;
/** On an iPhone, the voice gets its own sound channel, so the silent switch should not mute it and music gets quieter while it talks. */
const say = (words: string) => { Speech.stop().catch(() => {}); Speech.speak(words, { language: 'en-GB', rate: 0.95, useApplicationAudioSession: false }); };

/** The next turn, over the map, and said out loud while `loud`. */
export function NextTurn({ way, to, loud, onLoud, onWhole }: { way: Way; to: string; loud: boolean; onLoud: (on: boolean) => void; onWhole: () => void }) {
  const { icon, far, text, key } = nextOn(way, to);
  const said = useRef(new Set<string>());
  const when = key === 'there' || far <= NOW_M ? 'now' : far <= SOON_M ? 'soon' : 'first';
  useEffect(() => {
    const id = `${key} ${when}`;
    if (!loud || key === 'wait' || said.current.has(id)) return;
    // From further away, it says only the first one, to start the ride.
    if (when === 'first' && said.current.size) return;
    said.current.add(id);
    const metres = Math.round(far / 10) * 10;
    say(when === 'now' ? text : `In ${far >= 1000 ? `${(far / 1000).toFixed(1)} kilometres` : `${metres} metres`}, ${text[0].toLowerCase()}${text.slice(1)}`);
  }, [key, when, loud, far, text]);
  useEffect(() => () => { Speech.stop().catch(() => {}); }, []);
  return (
    <View style={{ gap: 10 }}>
      <View accessible accessibilityLiveRegion="polite" accessibilityLabel={far ? `${distance(far)}. ${text}` : text}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 76, borderRadius: 24, paddingHorizontal: 18, paddingVertical: 12, backgroundColor: '#141416' }}>
        <Icon name={ICON[icon]} size={38} tone="#FF5A1F" />
        <View style={{ flex: 1 }}>
          {far > 0 && <T size={24} weight={700} tone="#FFFFFF">{distance(far)}</T>}
          <T size={16} weight={600} tone="#FFFFFF" numberOfLines={2}>{text}</T>
        </View>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10 }} pointerEvents="box-none">
        <RoundButton dark icon={loud ? 'sound' : 'soundOff'} label={loud ? 'Turn the voice off' : 'Turn the voice on'} onPress={() => { if (loud) Speech.stop().catch(() => {}); onLoud(!loud); }} />
        <RoundButton dark icon="whole" label="See the whole way" onPress={onWhole} />
      </View>
    </View>
  );
}
