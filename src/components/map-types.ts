import type { Point, Vehicle } from '@/lib/types';
/** `named` shows a rider's name, `vehicle` is what they are drawn as, and `note` is a time over a place, like "4 min", next to its name. */
export type Marker = Point & { id: string; kind: 'home' | 'shop' | 'rider' | 'person'; label: string; named?: boolean; vehicle?: Vehicle | null; note?: string };
/**
 * `line` follows real roads. `walks` are drawn as dots: the short way from the road to a door, or a part we have no roads for.
 * With `track`, the map stays close to the rider and what is left of their way.
 * With `follow`, it rides along: close up on the rider, with the way ahead at the top.
 * `google` says the line is Google's own. Any other line comes from OpenStreetMap, whose name then shows.
 * A `still` map can't be moved, so a page with one still scrolls.
 */
export type MapProps = { markers: Marker[]; line?: Point[]; walks?: [Point, Point][]; track?: boolean; follow?: boolean; still?: boolean; google?: boolean };
