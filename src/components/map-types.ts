import type { Point } from '@/lib/types';
export type Marker = Point & { id: string; kind: 'home' | 'shop' | 'rider'; label: string };
export type MapProps = { markers: Marker[]; line?: Point[]; dashed?: boolean };
