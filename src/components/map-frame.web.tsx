import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { MAP_PAGE, type PageMessage } from './map-page';
import type { MapFrameRef } from './map-frame';
import { useColor } from '@/lib/theme';

/** The same map page, for previewing the app in a browser. */
export function MapFrame({ ref, onMessage }: { ref: Ref<MapFrameRef>; onMessage: (m: PageMessage) => void }) {
  const color = useColor();
  const frame = useRef<HTMLIFrameElement>(null);
  const listener = useRef(onMessage);
  useEffect(() => { listener.current = onMessage; });
  useImperativeHandle(ref, () => ({ call: (name, ...args) => (frame.current?.contentWindow as unknown as Record<string, (...a: unknown[]) => void> | null)?.[name]?.(...args) }), []);
  useEffect(() => {
    const hear = (e: MessageEvent) => { if (e.source === frame.current?.contentWindow && e.data?.map) listener.current(e.data.map); };
    window.addEventListener('message', hear);
    // Set here and not in the page, so the listener is there before the map says it is ready.
    if (frame.current) frame.current.srcdoc = MAP_PAGE;
    return () => window.removeEventListener('message', hear);
  }, []);
  return <iframe ref={frame} title="Map" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0, backgroundColor: color.ground }} />;
}
