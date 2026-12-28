import type { Session } from '@supabase/supabase-js';
import { createContext, use, useCallback, useEffect, useState, type ReactNode } from 'react';
import { registerForPush, unregisterPush } from './push';
import { call, isConfigured, supabase } from './supabase';
import type { Profile, Settings } from './types';

type Auth = {
  loading: boolean; error: string | null; session: Session | null; profile: Profile | null; settings: Settings | null;
  refresh: () => Promise<void>; signOut: () => Promise<void>;
};
const Context = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [started, setStarted] = useState(!isConfigured);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const userId = session?.user.id;

  useEffect(() => {
    if (!isConfigured) return;
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setStarted(true); });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      if (!next) setProfile(null);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const refresh = useCallback(async () => {
    if (!userId) return;
    const [p, s] = await Promise.all([
      supabase.from('profiles')
        .select('id, role, is_student, full_name, phone, room, receipt_email, recovery_email, offers_on_phone, on_hold_at, on_hold_note, hostel:hostels(id, name, lat, lng, is_private), verification:student_verifications(*)')
        .eq('id', userId).maybeSingle(),
      supabase.from('app_settings').select('weight_limit_percent, require_verified_student, require_student_email, student_email_domains, max_pickup_km, online_payments, test_payments').single(),
    ]);
    if (p.error || s.error) return setError('We could not load your account. Check your internet.');
    // The account was deleted while this phone was still signed in.
    if (!p.data) { await supabase.auth.signOut({ scope: 'local' }); return; }
    setError(null);
    setProfile(p.data as unknown as Profile);
    setSettings(s.data);
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refresh();
    registerForPush(userId);
  }, [userId, refresh]);

  const signOut = useCallback(async () => {
    // A signed-out rider can't answer, so stop sending them orders.
    if (profile?.role === 'rider') await call('set_online', { p_online: false });
    if (userId) await unregisterPush(userId);
    await supabase.auth.signOut({ scope: 'local' });
  }, [userId, profile?.role]);

  const mine = profile?.id === userId ? profile : null;
  const loading = !started || (Boolean(session) && !mine && !error);
  return <Context value={{ loading, error, session, profile: mine, settings, refresh, signOut }}>{children}</Context>;
}

export function useAuth() {
  const value = use(Context);
  if (!value) throw new Error('useAuth needs AuthProvider');
  return value;
}
/** For screens that only open after sign-in. */
export function useProfile() {
  const { profile } = useAuth();
  if (!profile) throw new Error('Not signed in');
  return profile;
}
