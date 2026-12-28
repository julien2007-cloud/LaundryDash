import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { HoldNotice, HomeButtons } from '@/components/help-rows';
import { Offers } from '@/components/offers';
import { Between, Chevron, Cloth, H1, Icon, Loading, Logo, Notice, P, RoundButton, Screen, T } from '@/components/ui';
import { useAuth, useProfile } from '@/lib/auth';
import { useDraft } from '@/lib/draft';
import { idName, kg, plural } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { OrderStatus } from '@/lib/types';
import { useUnreadChats } from '@/lib/use-chats';
import { useLive } from '@/lib/use-live';
import { useColor } from '@/lib/theme';

const NOW: Partial<Record<OrderStatus, string>> = {
  requested: 'Waiting for a rider', placed: 'Your rider is on the way', picked_up: 'On its way to the laundry', at_laundry: 'Waiting to be weighed',
  weight_check: 'Check the weight', reweigh: 'Being weighed again', disputed: 'We’re checking the weight', priced: 'Ready to pay', washing: 'Being washed',
  ready: 'Clean, waiting for a rider', returning: 'Clean clothes on the way',
};

export default function AddClothes() {
  const color = useColor();
  const profile = useProfile();
  const { refresh, settings } = useAuth();
  const draft = useDraft();
  const [open, setOpen] = useState<number | null>(null);
  const waiting = profile.verification?.status === 'pending';
  const active = useLive('student-home', async () => {
    if (waiting) await refresh();
    const { data, error } = await supabase.from('orders').select('id, order_number, status, paid_at')
      .not('status', 'in', '(delivered,cancelled,no_rider)').order('created_at');
    if (error) throw error;
    return data as { id: string; order_number: number; status: OrderStatus; paid_at: string | null }[];
  }, [{ table: 'orders', filter: `student_id=eq.${profile.id}` }]);

  const chats = useUnreadChats();
  const status = profile.verification?.status;
  if (!profile.hostel) return <Redirect href="/student/place" />;
  if (status === 'incomplete' || status === 'rejected') {
    const mail = profile.is_student && settings?.require_student_email && !profile.verification?.email_verified_at;
    return <Redirect href={mail ? '/student/email' : '/student/id-photos'} />;
  }
  if (!draft.categories.length) return <Loading />;

  const type = draft.categories.find((c) => c.id === open);
  const bar = (action: string, onPress: () => void, ready = true) => (
    <Pressable accessibilityRole="button" disabled={!ready} onPress={onPress}
      style={{ minHeight: 58, borderRadius: 29, backgroundColor: ready ? color.ink : color.soft, paddingHorizontal: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
      {draft.total ? <T size={17} weight={700} tone={color.white}>About {kg(draft.kg)}<T size={17} tone={color.onInk}>, {plural(draft.total, 'item')}</T></T> : <T size={17} tone={color.muted}>Nothing added yet</T>}
      <T size={17} weight={600} tone={ready ? color.white : color.muted}>{action}</T>
    </Pressable>
  );

  if (type) {
    return (
      <Screen back={() => setOpen(null)} footer={bar('Done', () => setOpen(null))}>
        <Between><View style={{ flex: 1, gap: 8 }}><H1 size={32}>{type.name}</H1><P>How many of each?</P></View><Cloth category={type.id} size={72} /></Between>
        <View>
          {type.items.map((item, i) => (
            <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 72, borderTopWidth: i ? 1 : 0, borderColor: color.line }}>
              <View style={{ flex: 1 }}><T size={17} weight={600}>{item.name}</T><T size={15} tone={color.muted}>About {kg(item.estimated_kg)} each</T></View>
              <RoundButton size={40} icon="minus" label={`Fewer ${item.name}`} onPress={() => draft.add(item.id, -1)} />
              <T size={20} weight={700} center style={{ width: 30 }}>{draft.counts[item.id] ?? 0}</T>
              <RoundButton size={40} icon="plus" dark label={`More ${item.name}`} onPress={() => draft.add(item.id, 1)} />
            </View>
          ))}
        </View>
      </Screen>
    );
  }
  return (
    <Screen top={<><Logo /><HomeButtons /></>}
      footer={bar('See laundries', () => router.push('/student/laundries'), draft.total > 0)}>
      <HoldNotice />
      {waiting && <Notice><T weight={600}>We’re checking your {idName(profile.verification?.id_type)}</T><T>You can look around now and order once it’s approved.</T></Notice>}
      {active.data?.map((o) => (
        <Pressable key={o.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/student/order/[id]', params: { id: o.id } })}
          style={{ backgroundColor: color.ink, borderRadius: 24, padding: 18, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <View style={{ flex: 1 }}><T size={17} weight={700} tone={color.white}>{o.status === 'priced' && o.paid_at ? 'Paid, washing starts soon' : NOW[o.status]}</T><T size={15} tone={color.onInk}>Order {o.order_number}{chats.some((c) => c.order_id === o.id) ? ', new message' : ''}</T></View>
          <Icon name="chev" size={20} tone={color.white} />
        </Pressable>
      ))}
      <Offers />
      <H1 size={28}>What are you washing?</H1>
      <View style={{ marginTop: -10 }}>
        {draft.categories.map((c, i) => {
          const n = c.items.reduce((sum, item) => sum + (draft.counts[item.id] ?? 0), 0);
          return (
            <Pressable key={c.id} accessibilityRole="button" accessibilityLabel={`${c.name}, ${n} added`} onPress={() => setOpen(c.id)}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64, borderTopWidth: i ? 1 : 0, borderColor: color.line, opacity: pressed ? 0.6 : 1 })}>
              <Cloth category={c.id} />
              <View style={{ flex: 1, minWidth: 0 }}><T weight={600}>{c.name}</T><T size={13} tone={color.muted} numberOfLines={1}>{c.items.map((x) => x.name).join(', ')}</T></View>
              {n > 0 && <T size={20} weight={700}>{n}</T>}
              <Chevron />
            </Pressable>
          );
        })}
      </View>
    </Screen>
  );
}
