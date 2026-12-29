import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { LaundryTabs } from '@/components/laundry-tabs';
import { Card, Chevron, H2, Line, ListRow, Loading, P, Row, Screen, Square, T, TotalRow } from '@/components/ui';
import { useProfile } from '@/lib/auth';
import { cediExact, day, kg, plural, time } from '@/lib/format';
import { call } from '@/lib/supabase';
import { useColor } from '@/lib/theme';
import type { LaundrySales } from '@/lib/types';
import { useLiveOnFocus } from '@/lib/use-live';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const BAR = 110;

export default function Sales() {
  const color = useColor();
  const { id } = useProfile();
  /** Null follows today, also past midnight. */
  const [picked, setPicked] = useState<string | null>(null);
  const { data, error, reload } = useLiveOnFocus(`sales-${id}`, () => call<LaundrySales>('laundry_sales', { p_day: picked }), [{ table: 'orders' }]);
  useEffect(() => { reload(); }, [picked, reload]);
  if (!data) return <Loading error={error} onRetry={reload} />;

  const { today, days, month, balance, payouts } = data;
  const ours = balance.sent - (balance.by_paystack ?? 0);
  const sold = days.find((d) => d.day === picked) ?? days[days.length - 1];
  const isToday = sold.day === today;
  const name = (day: string) => DAYS[new Date(`${day}T00:00:00Z`).getUTCDay()];
  const most = Math.max(...days.map((d) => d.laundry_gets));
  const week = days.reduce((n, d) => n + d.laundry_gets, 0);
  const stat = (label: string, amount: number) => (
    <View style={{ flex: 1, backgroundColor: color.soft, borderRadius: 24, paddingVertical: 14, paddingHorizontal: 16, gap: 2 }}>
      <T size={15} tone={color.muted}>{label}</T><T size={amount < 1000000 ? 22 : 18} weight={700} numberOfLines={1} adjustsFontSizeToFit>{cediExact(amount)}</T>
    </View>
  );
  return (
    <Screen title="Sales" sub="An order counts as soon as the customer pays." footer={<LaundryTabs at="sales" />}>
      <View accessible style={{ backgroundColor: color.raise, borderRadius: 28, padding: 22, gap: 4 }}>
        <T weight={600} tone={color.onRaiseMuted}>{isToday ? 'You made today' : `You made on ${name(sold.day)}`}</T>
        <T size={46} weight={700} tone={color.onRaise} numberOfLines={1} adjustsFontSizeToFit>{cediExact(sold.laundry_gets)}</T>
        <T tone={color.onRaiseMuted}>{sold.orders ? `From ${plural(sold.orders, 'paid order')}` : 'No paid orders'}</T>
      </View>
      <Card style={{ paddingHorizontal: 12 }}>
        <View style={{ paddingHorizontal: 6 }}><H2>Last 7 days</H2><P>Tap a day to see it</P></View>
        <View accessibilityRole="radiogroup" accessibilityLabel="Day" style={{ flexDirection: 'row' }}>
          {days.map((d) => {
            const on = d.day === sold.day;
            const height = most ? Math.max(4, Math.round((d.laundry_gets / most) * BAR)) : 4;
            return (
              <Pressable key={d.day} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${d.day === today ? 'Today' : name(d.day)}, ${cediExact(d.laundry_gets)}, ${plural(d.orders, 'paid order')}`}
                onPress={() => setPicked(d.day === today ? null : d.day)} style={({ pressed }) => ({ flex: 1, alignItems: 'center', gap: 8, opacity: pressed ? 0.6 : 1 })}>
                <View style={{ height: BAR, justifyContent: 'flex-end' }}>
                  <View style={{ width: 24, height, borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: on ? color.orange : color.border }} />
                </View>
                <T size={14} weight={on ? 700 : 500} tone={on ? color.ink : color.muted} numberOfLines={1}>{d.day === today ? 'Today' : name(d.day).slice(0, 3)}</T>
              </Pressable>
            );
          })}
        </View>
      </Card>
      <View style={{ flexDirection: 'row', gap: 8 }}>{stat('Last 7 days', week)}{stat('This month', month.laundry_gets)}</View>
      {(balance.earned > 0 || balance.sent !== 0) && (
        <Card>
          <View><H2>Your share</H2><P>{balance.by_paystack ? 'Paystack sends your share of a payment to your payout account, usually by the next working day. We send the rest ourselves.' : 'Customers pay Laundry Express, and we send you your share.'}</P></View>
          <Row label="Your share so far" value={cediExact(balance.earned)} />
          {balance.by_paystack ? <Row label="Sent by Paystack" value={cediExact(balance.by_paystack)} /> : null}
          {(ours > 0 || !balance.by_paystack) && <Row label={balance.by_paystack ? 'Sent by us' : 'Sent to you'} value={cediExact(ours)} />}
          <Line />
          <TotalRow label={balance.owed < 0 ? 'You owe Laundry Express' : 'Still to come'} value={cediExact(Math.abs(balance.owed))} size={22} />
          {balance.owed < 0 && <P>A customer got their money back after your share was sent. We will contact you about it.</P>}
          {payouts.map((p) => <Row key={p.id} label={`${p.amount < 0 ? 'You gave back, ' : ''}${day(p.created_at)}${p.note ? `, ${p.note}` : ''}`} value={cediExact(Math.abs(p.amount))} />)}
        </Card>
      )}
      {sold.orders > 0 && (
        <>
          <Card>
            <Row label="Customers paid" value={cediExact(sold.students_paid)} />
            <Row label="Laundry Express commission" value={`−${cediExact(sold.commission)}`} />
            <Line />
            <TotalRow label="You made" value={cediExact(sold.laundry_gets)} size={22} />
          </Card>
          <View style={{ gap: 6 }}>
            <H2>{isToday ? 'Paid today' : `Paid on ${name(sold.day)}`}</H2>
            {data.day !== sold.day ? <ActivityIndicator color={color.orange} style={{ padding: 20 }} /> : data.orders.map((o) => (
              <ListRow key={o.id} left={<Square size={52}>{o.order_number}</Square>} title={o.student_name ?? 'Student'} sub={`${kg(o.final_kg)}, paid ${time(o.paid_at)}`}
                right={<><T weight={600}>{cediExact(o.laundry_amount)}</T><Chevron /></>} onPress={() => router.push({ pathname: '/laundry/order/[id]', params: { id: o.id } })} />
            ))}
          </View>
        </>
      )}
    </Screen>
  );
}
