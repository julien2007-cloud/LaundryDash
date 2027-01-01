import { distanceKm } from './format';
import type { Point } from './types';

/** One position from the phone. `accuracy` is how far off it may be, in metres, and `age` how old it already was, in milliseconds. */
export type Fix = Point & { accuracy: number | null; at: number; age: number };

/** GPS in the open is exact to a few metres. A position from mobile masts or Wi-Fi can be a hundred metres off, or much more. */
const GOOD_M = 30;
/** Rougher than this could be another street, so it is never used. */
const ROUGH_M = 60;
/** GPS needs a moment to start. Until then only a good position counts, and later a rough one counts if nothing better came for this long. */
const WAIT_MS = 15000;
/** The first position a phone gives can be an old one that it kept. */
const KEPT_MS = 10000;
/** Faster than any rider, in metres a second (about 160 km/h). */
const TOO_FAST = 45;

/** Picks the positions that can be trusted, one after the other. Start a new one each time the phone starts looking. */
export function placePicker(startedAt: number) {
  let last: Fix | null = null;
  /** A place too far away to have been ridden to. It counts if the next position is there as well. */
  let odd: Fix | null = null;
  const off = (f: Fix) => f.accuracy ?? GOOD_M;
  const canBe = (a: Fix, b: Fix) => distanceKm(a, b) * 1000 - off(a) - off(b) <= TOO_FAST * Math.max(1, (b.at - a.at) / 1000);
  return (fix: Fix): boolean => {
    if (off(fix) > ROUGH_M) return false;
    const waiting = fix.at - (last?.at ?? startedAt) < WAIT_MS;
    // A phone with a wrong clock makes every position look old, so this only counts while waiting.
    if (waiting && (off(fix) > GOOD_M || (!last && fix.age > KEPT_MS))) return false;
    if (last && !canBe(last, fix) && !(odd && canBe(odd, fix))) { odd = fix; return false; }
    last = fix;
    odd = null;
    return true;
  };
}
