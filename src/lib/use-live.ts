import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { supabase } from './supabase';

type Watch = { table: string; filter?: string };

/**
 * Loads data, then loads it again whenever a watched row changes. It also checks every
 * 15 seconds and when the app comes back to the front, in case a live update was missed.
 */
export function useLive<T>(key: string | null, load: () => Promise<T>, watch: Watch[]) {
  const [state, setState] = useState<{ key: string | null; data: T | null; error: string | null }>({ key, data: null, error: null });
  const loader = useRef(load);
  const latest = useRef(0);
  useEffect(() => { loader.current = load; });

  const reload = useCallback(async () => {
    const turn = ++latest.current;
    try {
      const data = await loader.current();
      if (turn === latest.current) setState({ key, data, error: null });
    } catch (e) {
      // Keep showing the last good data while offline.
      if (turn === latest.current) setState((s) => ({ key, data: s.key === key ? s.data : null, error: (e as Error).message }));
    }
  }, [key]);

  const watchKey = JSON.stringify(watch);
  useEffect(() => {
    if (!key) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => { clearTimeout(timer); timer = setTimeout(reload, 120); };
    soon();
    const channel = supabase.channel(`${key}:${Math.random().toString(36).slice(2)}`);
    for (const w of JSON.parse(watchKey) as Watch[]) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table: w.table, filter: w.filter }, soon);
    }
    channel.subscribe((status) => { if (status === 'SUBSCRIBED') soon(); });
    const poll = setInterval(() => { if (AppState.currentState !== 'background') reload(); }, 15000);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') soon(); });
    return () => {
      clearTimeout(timer);
      clearInterval(poll);
      sub.remove();
      supabase.removeChannel(channel);
    };
  }, [key, watchKey, reload]);

  const fresh = state.key === key;
  return { data: fresh ? state.data : null, error: fresh ? state.error : null, reload };
}

/** Also loads again when the screen comes back into view, for data that changes in tables the app can't watch. */
export function useLiveOnFocus<T>(key: string, load: () => Promise<T>, watch: Watch[]) {
  const live = useLive(key, load, watch);
  const { reload } = live;
  useFocusEffect(useCallback(() => { reload(); }, [reload]));
  return live;
}

/** The current time, updated every second. */
export function useNow(active = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}
