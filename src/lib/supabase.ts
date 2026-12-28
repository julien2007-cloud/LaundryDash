import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_KEY;

export const isConfigured = Boolean(url && key);

let online = true;
const watchers = new Set<() => void>();
const setOnline = (now: boolean) => { if (now !== online) { online = now; watchers.forEach((tell) => tell()); } };
/** Every request goes through here, so the app knows when the phone has lost its internet. */
const tracked: typeof fetch = async (...request) => {
  try {
    const response = await fetch(...request);
    setOnline(true);
    return response;
  } catch (e) {
    if ((e as Error).name !== 'AbortError') setOnline(false);
    throw e;
  }
};
export const connection = {
  online: () => online,
  watch: (tell: () => void) => { watchers.add(tell); return () => { watchers.delete(tell); }; },
  /** Asks the server for a sign of life. */
  check: async () => { await tracked(`${url}/auth/v1/health`, { headers: { apikey: key ?? '' } }).catch(() => {}); return online; },
};

export const supabase = createClient(url || 'http://localhost', key || 'missing', {
  auth: { storage: AsyncStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  global: { fetch: tracked },
});

if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

/** Calls a database action and throws a readable error if it is refused. */
export async function call<T = void>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(readable(error.message));
  return data as T;
}

/** Asks one of our server functions (supabase/functions) and throws a readable error if it is refused. */
export async function ask<T = void>(fn: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(fn, { body });
  if (!error) return data as T;
  const response = error.context as Response | undefined;
  if (!response?.status) throw new Error('No connection. Check your internet and try again.');
  const reply = await response.json().catch(() => null) as { error?: string } | null;
  throw new Error(reply?.error ?? (response.status === 404 ? 'This is not ready yet. Try again later' : 'Something went wrong. Try again in a minute'));
}

export function readable(message: string) {
  if (/fetch|network|timed? ?out/i.test(message)) return 'No connection. Check your internet and try again.';
  return message;
}
