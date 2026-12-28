import type { Point } from '@/lib/types';
export type Marker = Point & { id: string; kind: 'home' | 'shop' | 'rider' | 'person'; label: string; named?: boolean };
/**
 * A plain line follows real roads. A dashed one is only a straight line between places. `named` shows a rider's name.
 * With `track`, the map stays close to the rider and what is left of their way.
 * A `still` map can't be moved, so a page with one still scrolls.
 */
export type MapProps = { markers: Marker[]; line?: Point[]; dashed?: boolean; track?: boolean; still?: boolean };
