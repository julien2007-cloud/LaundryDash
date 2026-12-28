import { Redirect, router } from 'expo-router';
import { View } from 'react-native';
import { HoldNotice, HomeButtons } from '@/components/help-rows';
import { LaundryTabs } from '@/components/laundry-tabs';
import { useAction } from '@/components/toast';
import { Between, Card, Chevron, H1, H2, Icon, ListRow, Loading, Logo, P, Screen, Square, T, Toggle } from '@/components/ui';
import { useProfile } from '@/lib/auth';
import { kg, plural, untilWords } from '@/lib/format';
import { call } from '@/lib/supabase';
import type { LaundryOrder } from '@/lib/types';
import { useLaundryHome } from '@/lib/use-laundry-home';
import { useNow } from '@/lib/use-live';
import { useColor } from '@/lib/theme';

const left = (iso: string, now: number) => {
  const min = Math.ceil((Date.parse(iso) - now) / 60000);
  if (min <= 0) return 'Time is up';
  return min < 60 ? `${min} min left` : `${Math.floor(min / 60)} h ${min % 60} left`;
};

export default function LaundryOrders() {
  const color = useColor();
  const profile = useProfile();
  const { busy, run } = useAction();
  const now = useNow();
  const { data, error, reload } = useLaundryHome(profile.id);
  if (!data) return <Loading error={error} onRetry={reload} />;
  const { laundry: l, orders } = data;
  // Orders already taken still need finishing, even when a change needs approval again.
  if (l.status !== 'active' && !orders.length) return <Redirect href="/laundry/setup" />;
  const off = data.discount && Date.parse(data.discount.ends_at) > now ? data.discount : null;
  const has = (...s: LaundryOrder['status'][]) => (o: LaundryOrder) => s.includes(o.status);
  const items = (o: LaundryOrder) => plural(o.item_count, 'item');
  const groups: [string, LaundryOrder[], (o: LaundryOrder) => string, boolean?][] = [
    ['Weigh now', orders.filter(has('at_laundry', 'reweigh')), (o) => (o.status === 'reweigh' ? 'Re-weigh' : 'Arrived'), true],
    ['Paid, start washing', orders.filter((o) => o.status === 'priced' && o.paid_at), () => 'Paid', true],
    ['Arriving', orders.filter(has('placed', 'picked_up')), (o) => (o.status === 'placed' ? 'Pickup' : 'On its way')],
    ['Waiting for the customer', orders.filter((o) => (o.status === 'priced' && !o.paid_at) || o.status === 'weight_check' || o.status === 'disputed'),
      (o) => (o.status === 'priced' ? 'Not paid yet' : o.status === 'disputed' ? 'On hold' : 'Checking weight')],
    ['Washing', orders.filter(has('washing')), (o) => left(o.wash_ends_at!, now)],
    ['Ready for pickup', orders.filter(has('ready')), (o) => (o.trip_status === 'no_rider' ? 'Ask riders again' : o.trip_status === 'accepted' ? 'Rider coming' : 'Asking riders')],
    ['Going back', orders.filter(has('returning')), () => 'With rider'],
    ['Done today', orders.filter(has('delivered')), () => 'Delivered'],
  ];
  const stat = (n: number, label: string, bg: string, tone = color.ink) => (
    <View style={{ flex: 1, backgroundColor: bg, borderRadius: 24, paddingVertical: 14, paddingHorizontal: 16 }}><T size={38} weight={700} tone={tone}>{n}</T><T size={15} weight={600} tone={tone}>{label}</T></View>
  );
  return (
    <Screen footer={<LaundryTabs at="orders" />} top={<><Logo /><HomeButtons label="Settings" href="/laundry/settings" /></>}>
      <HoldNotice />
      <Between>
        <View style={{ flex: 1, gap: 4 }}><H1>{l.name}</H1><P>{l.is_open ? `Open, ${plural(data.riders_online, 'rider')} online` : 'Closed. Customers can’t order from you'}</P></View>
        {l.status === 'active' && <Toggle on={l.is_open} label="Taking orders" disabled={busy === 'open'} onChange={(p_open) => run('open', async () => { await call('open_laundry', { p_open }); await reload(); })} />}
      </Between>
      {l.status !== 'active' && <Card bg={color.peach}><ListRow title={l.status === 'pending' ? 'We’re checking your changes' : 'Your changes need approval'} sub="You can finish the orders below. New ones start after approval." right={<Chevron />} onPress={() => router.push('/laundry/setup')} /></Card>}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {stat(orders.filter(has('placed', 'picked_up')).length, 'Arriving', color.orange, color.onOrange)}
        {stat(orders.filter(has('washing')).length, 'Washing', color.raise, color.onRaise)}
        {stat(orders.filter(has('ready')).length, 'Ready', color.soft)}
      </View>
      {l.status === 'active' && <Card bg={off ? color.peach : undefined} style={{ paddingVertical: 12, paddingHorizontal: 16 }}><ListRow left={<Square bg={off ? color.page : color.tile}><Icon name="tag" /></Square>} title={off ? `${off.percent}% off now` : 'Give a discount'} sub={off ? `Until ${untilWords(off.ends_at, now)}` : 'For today or longer. Customers are told'} right={<Chevron />} onPress={() => router.push('/laundry/discount')} /></Card>}
      {!orders.length && <P>No orders yet today. New ones show up here as soon as one of your riders accepts.</P>}
      {groups.filter(([, list]) => list.length).map(([title, list, note, hot]) => (
        <View key={title} style={{ gap: 6 }}>
          <H2>{title}</H2>
          {list.map((o) => (
            <ListRow key={o.id} left={<Square size={52} bg={hot ? color.peach : color.soft}>{o.order_number}</Square>} title={o.student_name ?? 'Student'} sub={o.final_kg ? kg(o.final_kg) : items(o)}
              right={<><T weight={600}>{note(o)}</T><Chevron /></>} onPress={() => router.push({ pathname: '/laundry/order/[id]', params: { id: o.id } })} />
          ))}
        </View>
      ))}
    </Screen>
  );
}
