import { router } from 'expo-router';
import { useEffect, useRef } from 'react';
import { useAuth, useProfile } from './auth';
import { supabase } from './supabase';
import type { Role } from './types';
import { useLiveOnFocus } from './use-live';

/** Where an alert leads. `link` is 'help', 'chat/<trip>' or 'offer/<discount>', which shows on the first page. Null if there is nothing to open. */
export function openAlert(role: Role, order?: string | null, link?: string | null) {
  if (link === 'help') return router.push('/help');
  if (link?.startsWith('chat/') && role !== 'laundry') return router.push({ pathname: '/chat/[trip]', params: { trip: link.slice(5) } });
  if (order && role !== 'rider') return router.push({ pathname: role === 'student' ? '/student/order/[id]' : '/laundry/order/[id]', params: { id: order } });
  // A rider answers and rides on the first page. Everything else, like an approved ID, shows there too.
  return router.dismissTo('/');
}

/** How many alerts are unread. A new one can mean the account changed, like an approved ID, so load that again too. */
export function useAlertCount() {
  const { id } = useProfile();
  const { refresh } = useAuth();
  const { data } = useLiveOnFocus(`alert-count-${id}`, async () => {
    const { count, error } = await supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null);
    if (error) throw error;
    return count ?? 0;
  }, [{ table: 'notifications', filter: `user_id=eq.${id}` }]);
  const before = useRef<number | null>(null);
  useEffect(() => {
    if (data === null) return;
    if (before.current !== null && data > before.current) refresh();
    before.current = data;
  }, [data, refresh]);
  return data ?? 0;
}
