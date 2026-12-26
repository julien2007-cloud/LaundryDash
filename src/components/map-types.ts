import type { Point } from '@/lib/types';
export type Marker = Point & { id: string; kind: 'home' | 'shop' | 'rider'; label: string; named?: boolean };
/** A plain line follows real roads. A dashed one is only a straight line between places. `named` shows a rider's name. */
export type MapProps = { markers: Marker[]; line?: Point[]; dashed?: boolean };
