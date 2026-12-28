import { useState } from 'react';
import { View } from 'react-native';
import { HoldNotice } from '@/components/help-rows';
import { useAction, useToast } from '@/components/toast';
import { Between, Button, Card, ConfirmButton, Field, H2, Icon, Line, Loading, Notice, P, Pills, Row, Screen, Square, T } from '@/components/ui';
import { useProfile } from '@/lib/auth';
import { cedi, less, plural, untilWords } from '@/lib/format';
import { call } from '@/lib/supabase';
import { useColor } from '@/lib/theme';
import { useNow } from '@/lib/use-live';
import { useLaundryHome } from '@/lib/use-laundry-home';

const PERCENTS = [10, 15, 20, 25, 30, 50];
/** Hours count from now. Days run until midnight, so 1 day is the rest of today. */
const TIMES = [['today', 'All of today'], ['3h', '3 hours'], ['6h', '6 hours'], ['12h', '12 hours'], ['2d', '2 days'], ['3d', '3 days'], ['7d', '1 week']] as const;
type Time = (typeof TIMES)[number][0];
const lasts = (t: Time) => (t === 'today' ? { p_days: 1 } : t.endsWith('d') ? { p_days: parseInt(t, 10) } : { p_hours: parseInt(t, 10) });

/** When it ends, the same way the database works it out. Ghana's clock has no summer time and no offset. */
function endOf(t: Time, now: number) {
  const { p_hours, p_days = 0 } = lasts(t) as { p_hours?: number; p_days?: number };
  if (p_hours) return new Date(now + p_hours * 3600000).toISOString();
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + p_days)).toISOString();
}

/** The laundry takes a part off its washing prices for a while, and customers are told. */
export default function Discount() {
  const color = useColor();
  const profile = useProfile();
  const toast = useToast();
  const now = useNow();
  const { busy, run } = useAction();
  const { data, error, reload } = useLaundryHome(profile.id);
  const [typed, setTyped] = useState('20');
  const [time, setTime] = useState<Time>('today');
  if (!data) return <Loading error={error} onRetry={reload} />;
  const { laundry: l, discount: d } = data;
  const price = l.price_per_kg ?? 0;

  if (d && Date.parse(d.ends_at) > now) {
    const stop = () => run('stop', async () => { await call('stop_discount'); await reload(); toast('Your normal prices are back'); });
    return (
      <Screen back title={`${d.percent}% off now`} sub={`Until ${untilWords(d.ends_at, now)}. Then your normal prices come back by themselves.`}
        footer={<ConfirmButton title="Stop the discount" confirm="Yes, stop it now" busy={busy === 'stop'} onPress={stop} />}>
        <Card>
          <Row label="Wash and fold" value={`${cedi(less(price, d.percent))} per kg`} />
          <Row label="Normal price" value={`${cedi(price)} per kg`} />
          <Line />
          <Row label="Orders with it so far" value={String(d.orders)} />
          {d.told > 0 && <Row label="Alert sent to" value={plural(d.told, 'customer')} />}
        </Card>
        <P>If you stop early, orders already placed keep the discount.</P>
        {!l.is_open && <Notice><T weight={600}>You are closed</T><T>Customers only see your discount while you are open.</T></Notice>}
      </Screen>
    );
  }

  const percent = /^\d{1,2}$/.test(typed.trim()) ? Number(typed) : 0;
  const good = percent >= 5 && percent <= 70;
  const ends = untilWords(endOf(time, now), now);
  const start = () => run('start', async () => {
    if (!good) throw new Error('Choose a discount between 5% and 70%');
    await call('start_discount', { p_percent: percent, ...lasts(time) });
    await reload();
    toast('Your discount has started');
  });
  return (
    <Screen back title="Give a discount" sub="It comes off all your washing prices. Pickup and return stay the same."
      footer={<Button title={good ? `Start ${percent}% off` : 'Start the discount'} disabled={!l.is_open || Boolean(profile.on_hold_at)} busy={busy === 'start'} onPress={start} />}>
      <HoldNotice />
      {!l.is_open && <Notice><T weight={600}>Open your laundry first</T><T>Customers can only use a discount while you take orders.</T></Notice>}
      <H2>How much off?</H2>
      <Pills label="How much off?" options={PERCENTS.map((n) => [String(n), `${n}%`] as const)} value={typed} onChange={setTyped} />
      <Field label="Or type your own, in %" value={typed} onChangeText={(t) => setTyped(t.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={2} hint="From 5 to 70" />
      <H2>For how long?</H2>
      <Pills<Time> label="For how long?" options={[...TIMES]} value={time} onChange={setTime} />
      {good && (
        <Card>
          <Row label="Wash and fold" value={`${cedi(less(price, percent))} per kg`} />
          <Row label="Normal price" value={`${cedi(price)} per kg`} />
          <Row label="Ends" value={ends} />
          <Line />
          <T size={15} tone={color.muted}>Customers get this alert</T>
          <Between>
            <Square bg={color.tile}><Icon name="tag" /></Square>
            <View style={{ flex: 1, gap: 2 }}><T weight={600}>{`${l.name} is offering a ${percent}% discount today`}</T><T size={15} tone={color.muted}>{`Washing costs less until ${ends}.`}</T></View>
          </Between>
        </Card>
      )}
      <P>You pay for the discount, so your share and our commission both get smaller. Customers get at most one discount alert a day from you.</P>
    </Screen>
  );
}
