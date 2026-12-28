import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Chevron, Loading, P, Screen, T } from '@/components/ui';
import { openAlert } from '@/lib/alerts';
import { useProfile } from '@/lib/auth';
import { day } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useColor } from '@/lib/theme';
import type { Alert } from '@/lib/types';
import { useLive } from '@/lib/use-live';

/** Everything we told this person, newest first. Opening the page marks it all as read. */
export default function Alerts() {
  const color = useColor();
  const { id, role } = useProfile();
  /** The ones that were new when this page opened, so their mark stays while it is open. */
  const [fresh, setFresh] = useState<string[]>([]);
  const { data, error, reload } = useLive(`alerts-${id}`, async () => {
    const r = await supabase.from('notifications').select('id, title, message, order_id, link, read_at, created_at').order('created_at', { ascending: false }).limit(60);
    if (r.error) throw r.error;
    const list = r.data as Alert[];
    const unread = list.filter((a) => !a.read_at).map((a) => a.id);
    if (unread.length) {
      setFresh((f) => [...new Set([...f, ...unread])]);
      await supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null);
    }
    return list;
  }, [{ table: 'notifications', filter: `user_id=eq.${id}` }]);
  if (!data) return <Loading error={error && 'We could not load your alerts. Check your internet.'} onRetry={reload} />;
  return (
    <Screen back title="Alerts">
      {!data.length && <P>Nothing yet. News about your orders and your account shows up here.</P>}
      <View>
        {data.map((a, i) => (
          <Pressable key={a.id} accessibilityRole="button" onPress={() => openAlert(role, a.order_id, a.link)}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 4, borderTopWidth: i ? 1 : 0, borderColor: color.line, opacity: pressed ? 0.6 : 1 })}>
            <View accessible={fresh.includes(a.id)} accessibilityLabel="New" style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: fresh.includes(a.id) ? color.orange : undefined }} />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <T size={17} weight={600}>{a.title}</T><T size={15} tone={color.muted}>{a.message}</T><T size={13} tone={color.muted}>{day(a.created_at)}</T>
            </View>
            <Chevron />
          </Pressable>
        ))}
      </View>
    </Screen>
  );
}
