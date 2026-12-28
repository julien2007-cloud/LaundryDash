import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Face, PrivatePhoto } from '@/components/private-photo';
import { useAction } from '@/components/toast';
import { Between, Button, callPhone, Card, Chevron, ConfirmButton, H2, Icon, Line, ListRow, Loading, P, RoundButton, Row, Screen, Square, T, Toggle } from '@/components/ui';
import { day, firstName, listed, showPhone } from '@/lib/format';
import { call } from '@/lib/supabase';
import type { RiderDetails, RiderFile, RiderTrip } from '@/lib/types';
import { VEHICLES } from '@/lib/use-rider-setup';
import { useLive } from '@/lib/use-live';
import { useColor } from '@/lib/theme';

const list = () => router.dismissTo('/laundry/riders');
const openOrder = (id: string) => router.push({ pathname: '/laundry/order/[id]', params: { id } });
const where = (t: RiderTrip) => {
  if (t.kind === 'pickup') return t.status === 'accepted' ? `Collecting at ${t.hostel}` : `On the way to you from ${t.hostel}`;
  return t.status === 'accepted' ? 'Coming to you for the clean clothes' : `Returning to ${t.hostel}`;
};

export default function Rider() {
  const color = useColor();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, reload } = useLive(`rider-page-${id}`, async () => ({ rider: await call<RiderDetails | null>('laundry_rider', { p_rider: id }) }),
    [{ table: 'riders', filter: `id=eq.${id}` }, { table: 'orders' }]);
  const [removing, setRemoving] = useState(false);
  const { busy, run } = useAction();
  if (!data) return <Loading error={error} onRetry={reload} />;
  const r = data.rider;
  if (!r) return <Screen back={list} title="Not one of your riders" footer={<Button title="Back to my riders" onPress={list} />} />;
  const name = firstName(r.name);
  const busyNow = r.current.length > 0;
  if (removing && !busyNow) return <Remove r={r} onKeep={() => setRemoving(false)} />;

  const pause = (on: boolean) => run('pause', async () => { await call('pause_rider', { p_rider: r.id, p_paused: !on }); await reload(); });
  const move = (t: RiderTrip) => run(t.trip_id, async () => { await call('move_trip', { p_trip: t.trip_id }); await reload(); });
  const numbers = listed(r.current.map((t) => t.order_number));
  const stat = (n: number, label: string) => <Card style={{ flex: 1, paddingVertical: 14, paddingHorizontal: 16, gap: 0 }}><T size={38} weight={700}>{n}</T><T size={15} weight={600}>{label}</T></Card>;
  return (
    <Screen back={list} title={r.name}
      footer={<>{busyNow && <T center tone={color.muted}>{`You can remove ${name} once order${r.current.length > 1 ? 's' : ''} ${numbers} ${r.current.length > 1 ? 'are' : 'is'} finished or with another rider.`}</T>}<Button kind="soft" title="Remove rider" disabled={busyNow} onPress={() => setRemoving(true)} /></>}>
      <Card style={{ padding: 16 }}>
        <ListRow left={<Face size={52} bg={color.tile} name={r.name} path={r.photo} />} title={showPhone(r.phone)} sub={[r.vehicle && VEHICLES[r.vehicle], !r.setup_done ? 'setting up' : r.is_paused ? 'paused' : r.is_online ? 'online' : 'offline'].filter(Boolean).join(', ')}
          right={<RoundButton icon="phone" dark label={`Call ${r.name}`} onPress={() => callPhone(r.phone)} />} />
      </Card>
      {busyNow && (
        <View style={{ gap: 8 }}>
          <H2>On now</H2>
          {r.current.map((t) => (
            <View key={t.trip_id} style={{ gap: 8 }}>
              <ListRow left={<Square size={52} bg={color.peach}>{t.order_number}</Square>} title={t.student ?? 'Customer'} sub={where(t)} right={<Chevron />} label={`Order ${t.order_number}`} onPress={() => openOrder(t.order_id)} />
              {t.status === 'accepted' && <ConfirmButton title="Give to another rider" confirm={`Yes, move order ${t.order_number}`} busy={busy === t.trip_id} onPress={() => move(t)} />}
            </View>
          ))}
          {r.current.some((t) => t.status === 'accepted') && <P>Your other online riders are asked. If none accepts a pickup, the customer’s order is not placed.</P>}
        </View>
      )}
      <View style={{ flexDirection: 'row', gap: 8 }}>{stat(r.trips_today, 'Trips today')}{stat(r.trips_week, 'Trips this week')}</View>
      <Card style={{ padding: 18 }}>
        <Between>
          <View style={{ flex: 1 }}><T size={17} weight={600}>Gets new orders</T><T size={15} tone={color.muted}>{r.is_paused ? `Turn on to let ${name} go online` : `Turn off to pause ${name}`}</T></View>
          <Toggle on={!r.is_paused} label="Gets new orders" disabled={busy === 'pause'} onChange={pause} />
        </Between>
      </Card>
      <Details r={r} />
      {r.recent.length > 0 && (
        <View style={{ gap: 6 }}>
          <H2>Recent trips</H2>
          {r.recent.map((t) => (
            <ListRow key={t.trip_id} left={<Square size={52}>{t.order_number}</Square>} title={t.student ?? 'Customer'} sub={`${t.kind === 'pickup' ? 'Picked up at' : 'Returned to'} ${t.hostel}`}
              right={<T weight={600}>{day(t.done_at)}</T>} label={`Order ${t.order_number}`} onPress={() => openOrder(t.order_id)} />
          ))}
        </View>
      )}
    </Screen>
  );
}

const FILES: [Exclude<RiderFile, 'photo'>, string][] = [['ghana_card_front', 'Ghana Card, front'], ['ghana_card_back', 'Ghana Card, back'], ['licence', 'Driver’s licence'], ['insurance', 'Vehicle insurance'], ['courier_licence', 'Courier licence']];
/** What the rider added at setup. Tapping a document opens it below its row. */
function Details({ r }: { r: RiderDetails }) {
  const color = useColor();
  const [open, setOpen] = useState<string | null>(null);
  const d = r.details;
  const files = FILES.filter(([kind]) => d?.[kind]);
  if (!d || (!files.length && !d.emergency_name)) return null;
  return (
    <View style={{ gap: 8 }}>
      <H2>Rider’s details</H2>
      <P>Check that the photo and name match the Ghana Card. Customers can’t see this.</P>
      <Card style={{ paddingVertical: 14, paddingHorizontal: 16 }}>
        {d.ghana_card_number ? <Row label="Ghana Card" value={d.ghana_card_number} /> : null}
        {d.plate_number ? <Row label="Number plate" value={d.plate_number} /> : null}
        {files.map(([kind, title]) => (
          <View key={kind} style={{ gap: 8 }}>
            <Line />
            <ListRow left={<Square bg={color.tile}><Icon name={kind.startsWith('ghana') || kind === 'licence' ? 'id' : 'doc'} /></Square>} title={title} label={`${open === kind ? 'Close' : 'Open'} ${title}`} right={<Chevron />} onPress={() => setOpen(open === kind ? null : kind)} />
            {open === kind && <PrivatePhoto bucket="rider-documents" path={d[kind]!} label={title} height={220} />}
          </View>
        ))}
        {d.emergency_name ? (
          <>
            <Line />
            <ListRow title={d.emergency_name} sub={`Emergency contact, ${d.emergency_relation.toLowerCase()}`} right={<RoundButton icon="phone" dark label={`Call ${d.emergency_name}`} onPress={() => callPhone(d.emergency_phone)} />} />
          </>
        ) : null}
      </Card>
    </View>
  );
}

function Remove({ r, onKeep }: { r: RiderDetails; onKeep: () => void }) {
  const color = useColor();
  const { busy, run } = useAction();
  const name = firstName(r.name);
  const remove = () => run('remove', async () => { await call('remove_rider', { p_rider: r.id }); list(); });
  const joined = new Date(r.joined_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <Screen back={onKeep} title={`Remove ${name}?`} sub={`If ${name} only needs a break, pause new orders instead.`}
      footer={<><Button title={`Remove ${name}`} busy={busy === 'remove'} onPress={remove} /><Button kind="soft" title={`Keep ${name}`} onPress={onKeep} /></>}>
      <Card style={{ padding: 16 }}><ListRow left={<Face size={52} bg={color.tile} name={r.name} path={r.photo} />} title={r.name} sub={`With you since ${joined}`} /></Card>
      <Card style={{ paddingVertical: 14, paddingHorizontal: 16 }}>
        <ListRow left={<Square bg={color.tile}><Icon name="close" /></Square>} title="No more orders from you" sub={`${name} can’t go online for your laundry`} />
        <ListRow left={<Square bg={color.tile}><Icon name="bag" /></Square>} title="Past trips stay" sub="You can still see who carried each order" />
        <ListRow left={<Square bg={color.tile}><Icon name="plus" /></Square>} title={`You can add ${name} again`} sub="With a new invite code" />
      </Card>
    </Screen>
  );
}
