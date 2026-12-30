import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Face } from '@/components/private-photo';
import { ReportRow } from '@/components/help-rows';
import { ScalePhoto } from '@/components/scale-photo';
import { useAction } from '@/components/toast';
import {
  Between, BigNumber, Button, Card, Countdown, DoneScreen, H2, Icon, ItemList, KgInput, Line, ListRow, Loading, Note, Person, Row, Screen, Square, T, TotalRow,
} from '@/components/ui';
import { cedi, cediExact, day, firstName, itemCount, kg, parseKg, plural, range, time, total } from '@/lib/format';
import { takePhoto, uploadPhoto, type Photo } from '@/lib/photo';
import { call } from '@/lib/supabase';
import type { Order } from '@/lib/types';
import { useLive } from '@/lib/use-live';
import { useColor } from '@/lib/theme';

type Props = { o: Order; reload: () => Promise<void> };
/** Back to the tab it was opened from: Orders or Sales. */
const home = () => (router.canGoBack() ? router.back() : router.replace('/laundry'));

export default function LaundryOrderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: o, error, reload } = useLive(`order-${id}`, () => call<Order>('get_order', { p_order: id }), [{ table: 'orders', filter: `id=eq.${id}` }]);
  const [weighing, setWeighing] = useState(false);
  if (!o) return <Loading error={error} onRetry={reload} />;
  const props = { o, reload };
  switch (o.status) {
    case 'placed':
    case 'picked_up': return <Arriving {...props} />;
    case 'at_laundry':
    case 'reweigh':
      if (weighing) return <Weigh {...props} onClose={() => setWeighing(false)} />;
      return o.status === 'reweigh' ? <WeighAgain {...props} onWeigh={() => setWeighing(true)} /> : <Arrived {...props} onWeigh={() => setWeighing(true)} />;
    case 'weight_check':
    case 'disputed': return <OnHold {...props} />;
    case 'priced': return <Priced {...props} />;
    case 'washing': return <Washing {...props} />;
    case 'ready': return <Ready {...props} />;
    case 'cancelled': return <Screen back={home} title="Order cancelled" sub={o.cancel_note ? `Laundry Express cancelled order ${o.order_number}.` : `The customer cancelled order ${o.order_number} before pickup.`}>{o.cancel_note && <Card><T size={15} weight={600}>Why</T><T>{o.cancel_note}</T></Card>}<ReportRow order={o.id} /></Screen>;
    default: return (
      <DoneScreen back={home} title={`Order ${o.order_number} is ${o.status === 'delivered' ? 'complete' : 'on its way'}`}
        sub={o.status === 'delivered' ? `Delivered to ${o.hostel.name}, ${day(o.delivered_at!)}.` : `${firstName(o.trip?.rider_name)} is taking it back to ${o.hostel.name}.`} footer={<Button title="Done" onPress={home} />}>
        <Card><Row label="Customer" value={o.student?.name ?? 'Customer'} /><Row label="Weight" value={kg(o.final_kg!)} /><Row label="Customer paid" value={cediExact(o.final_price!)} /><Row label="You receive" value={cediExact(o.laundry_amount!)} />{o.trip?.collected_at && <Row label="Handed over" value={time(o.trip.collected_at)} />}</Card>
        <ReportRow order={o.id} />
      </DoneScreen>
    );
  }
}
const Student = ({ o }: { o: Order }) => <Person name={o.student?.name} sub={o.hostel.name} />;

const Arriving = ({ o }: Props) => (
  <Screen back={home} title={`Order ${o.order_number} is coming`} sub={o.status === 'placed' ? 'Your rider is going to collect it.' : 'Your rider has it and is on the way to you.'}>
    <Card><Student o={o} /><Person left={<Face name={o.trip?.rider_name} path={o.trip?.rider_photo} />} name={o.trip?.rider_name} phone={o.trip?.rider_phone} sub="Your rider" /></Card>
    <Note from={o.student?.name ?? 'the customer'} note={o.note} />
    <Card><Row label="Service" value={o.package_name} /><Row label="Estimated weight" value={kg(o.estimated_kg)} /></Card>
    <H2>{plural(itemCount(o.items), 'item')}</H2>
    <ItemList items={o.items} />
  </Screen>
);

const Arrived = ({ o, onWeigh }: Props & { onWeigh: () => void }) => {
  const color = useColor();
  return (
  <Screen back={home} title={`Order ${o.order_number} has arrived`} footer={<Button title="Weigh the clothes" onPress={onWeigh} />}>
    <Card><Student o={o} /><ListRow left={<Square bg={color.tile}><Icon name="bike" /></Square>} title={`Brought by ${o.trip?.rider_name ?? 'your rider'}`} sub={o.trip?.done_at ? time(o.trip.done_at) : undefined} /></Card>
    <Note from={o.student?.name ?? 'the customer'} note={o.note} />
    <Card><Row label="Service" value={o.package_name} /><Row label="Estimated weight" value={kg(o.estimated_kg)} /></Card>
    <H2>{`Listed by the customer, ${plural(itemCount(o.items), 'item')}`}</H2>
    <ItemList items={o.items} />
    <ReportRow order={o.id} />
  </Screen>
);
};

const WeighAgain = ({ o, onWeigh }: Props & { onWeigh: () => void }) => {
  const color = useColor();
  return (
  <Screen back={home} title={`Weigh order ${o.order_number} again`} sub="Your weight puts the price above the range the customer was given, and they asked for a re-weigh." footer={<Button title="Weigh again" onPress={onWeigh} />}>
    <Weights o={o} />
    <Student o={o} />
    <T tone={color.muted}>Take a new photo of the scale. Payment and washing wait until the weight is settled.</T>
  </Screen>
);
};
const Weights = ({ o }: { o: Order }) => {
  const color = useColor();
  return (
  <View style={{ flexDirection: 'row', gap: 8 }}>
    <Card style={{ flex: 1, padding: 18, gap: 4 }}><T size={15} weight={500}>Our estimate</T><T size={34} weight={700}>{kg(o.estimated_kg)}</T></Card>
    <Card bg={color.peach} style={{ flex: 1, padding: 18, gap: 4 }}><T size={15} weight={500}>Your weight</T><T size={34} weight={700}>{kg(o.weighing!.kg)}</T></Card>
  </View>
);
};

/** The laundry enters only a weight and a photo. The database works out the price. */
function Weigh({ o, reload, onClose }: Props & { onClose: () => void }) {
  const color = useColor();
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<Photo | null>(null);
  const { busy, run } = useAction();
  const value = parseKg(text);
  const student = firstName(o.student?.name);
  const take = () => run('photo', async () => { const p = await takePhoto(); if (p) setPhoto(p); });
  const send = () => run('send', async () => {
    if (!value || !photo) return;
    const p_photo = await uploadPhoto('scale-photos', o.id, 'scale', photo);
    await call('set_weight', { p_order: o.id, p_kg: value, p_photo });
    onClose();
    await reload();
  });
  return (
    <Screen back={onClose} title="Weigh the clothes" sub="Enter the weight and the app works out the price."
      footer={<Button title={`Send price to ${student}`} disabled={!value || !photo} busy={busy === 'send'} onPress={send} />}>
      <KgInput value={text} onChange={setText} />
      <Card style={{ paddingVertical: 14, paddingHorizontal: 16 }}>
        <Between>
          {photo ? <Image source={photo.uri} contentFit="cover" style={{ width: 56, height: 56, borderRadius: 14 }} /> : <Square size={56} bg={color.tile}><Icon name="cam" /></Square>}
          <View style={{ flex: 1 }}><T size={17} weight={600}>Photo of the scale</T><T size={15} tone={color.muted}>{student} will see it</T></View>
          <Button kind="soft" title={photo ? 'Retake' : 'Take'} label={photo ? 'Retake photo of the scale' : 'Take photo of the scale'} busy={busy === 'photo'} onPress={take} style={{ backgroundColor: color.tile, minHeight: 48, borderRadius: 24 }} />
        </Between>
      </Card>
      <Card>
        <Row label={`${student}’s price range`} value={range(o.estimated_low, o.estimated_high)} />
        <Row label={value ? `${o.package_name}, ${kg(value)}` : o.package_name} value={value ? cediExact(total(value, o.price_per_kg, 0)) : `${cedi(o.price_per_kg)} per kg`} />
        {o.discount_percent > 0 && <Row label="Your discount, already taken off" value={`${o.discount_percent}%`} />}
        <Row label="Transport" value={cediExact(o.transport_fee)} />
      </Card>
      <Card bg={color.peach}><Between><T size={18} weight={700}>Final price</T><T size={34} weight={700}>{value ? cediExact(total(value, o.price_per_kg, o.transport_fee)) : '–'}</T></Between></Card>
    </Screen>
  );
}

const OnHold = ({ o }: Props) => (
  <Screen back={home} title={o.status === 'disputed' ? 'Laundry Express is deciding' : `Waiting for ${firstName(o.student?.name)}`}
    sub={o.status === 'disputed' ? 'We’re looking at both scale photos. Don’t start washing yet.' : 'Your weight puts the price above the range the customer was given, so they are checking it. Don’t start washing yet.'}>
    <Weights o={o} />
    <ScalePhoto path={o.weighing!.photo} />
    <ReportRow order={o.id} />
  </Screen>
);

/** Where the customer's money goes. */
const FeeSplit = ({ o }: { o: Order }) => (
  <Card>
    <Row label={`${o.package_name}, ${kg(o.final_kg!)}`} value={cediExact(o.service_amount!)} />
    {o.discount_percent > 0 && <Row label="Your discount, already taken off" value={`${o.discount_percent}%`} />}
    <Row label="Transport" value={cediExact(o.transport_fee)} />
    <Row label={`Laundry Express commission, ${o.commission_percent}%`} value={`−${cediExact(o.commission_amount!)}`} />
    <Line />
    <TotalRow label="You receive" value={cediExact(o.laundry_amount!)} />
  </Card>
);

function Priced({ o, reload }: Props) {
  const color = useColor();
  const { busy, run } = useAction();
  const student = firstName(o.student?.name);
  const price = cediExact(o.final_price!);
  const facts = <Card><Row label="Order number" value={String(o.order_number)} /><Row label="Estimated weight" value={kg(o.estimated_kg)} /><Row label="Your weight" value={kg(o.final_kg!)} /></Card>;
  if (o.paid_at) {
    const by = o.payment_channel === 'mobile_money' ? 'mobile money' : o.payment_channel === 'bank_transfer' ? 'bank' : '';
    return <DoneScreen back={home} title={`${student} paid ${price}`} sub={`${by ? `By ${by}, for` : 'For'} order ${o.order_number}.`} footer={<Button title="Start washing" busy={busy === 'wash'} onPress={() => run('wash', async () => { await call('start_wash', { p_order: o.id }); await reload(); })} />}><Note from={o.student?.name ?? 'the customer'} note={o.note} /><FeeSplit o={o} />{facts}</DoneScreen>;
  }
  return (
    <Screen back={home} title={`Price sent to ${student}`} sub={`Washing starts once ${student} has paid.`} footer={<Button title="Start washing after payment" disabled />}>
      <Card bg={color.peach}><T size={17} weight={500}>Final price</T><T size={56} weight={700}>{price}</T></Card>
      <FeeSplit o={o} />
      {facts}
      <ListRow left={<Square><Icon name="clock" /></Square>} title="Waiting for payment" sub={`${student} was notified at ${time(o.weighing!.at)}`} />
    </Screen>
  );
}

function Washing({ o, reload }: Props) {
  const color = useColor();
  const { busy, run } = useAction();
  const student = firstName(o.student?.name);
  return (
    <Screen back={home} title={`Washing order ${o.order_number}`} sub={`${student} sees the same timer.`} footer={<Button title="Mark as ready" busy={busy === 'ready'} onPress={() => run('ready', async () => { await call('mark_ready', { p_order: o.id }); await reload(); })} />}>
      <Countdown title="Time left" start={o.wash_started_at!} end={o.wash_ends_at!} />
      <H2>Add time</H2>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: -8 }}>
        {([[15, '15 min'], [30, '30 min'], [60, '1 hour']] as const).map(([m, title]) => (
          <Button key={m} kind="soft" title={title} label={`Add ${title}`} busy={busy === title} style={{ flex: 1, minHeight: 52, paddingHorizontal: 8, backgroundColor: color.page, borderWidth: 1.5, borderColor: color.line }} onPress={() => run(title, async () => { await call('add_wash_time', { p_order: o.id, p_minutes: m }); await reload(); })} />
        ))}
      </View>
      <Card><Row label="Customer" value={o.student?.name ?? 'Customer'} /><Row label="Service" value={o.package_name} /><Row label="Weight" value={kg(o.final_kg!)} /><Row label="Payment" value={`Paid ${cediExact(o.final_price!)}`} /></Card>
      <Note from={o.student?.name ?? 'the customer'} note={o.note} />
      <ReportRow order={o.id} />
    </Screen>
  );
}

function Ready({ o, reload }: Props) {
  const { busy, run } = useAction();
  const t = o.trip;
  const none = t?.status === 'no_rider';
  return (
    <Screen back={home} title="Ready for pickup" sub={none ? 'None of your riders took the return trip. Ask them again when one is free.' : t?.status === 'accepted' ? 'Give the bag to your rider. They mark it as collected.' : 'We’re asking your riders to take it back.'}
      footer={none && <Button title="Ask my riders again" busy={busy === 'ask'} onPress={() => run('ask', async () => { await call('request_return', { p_order: o.id }); await reload(); })} />}>
      <BigNumber label="Put this number on the bag" n={o.order_number} />
      {t?.status === 'accepted' && <Person name={t.rider_name} phone={t.rider_phone} sub="Coming to collect it" />}
      <Card><Row label="Customer" value={o.student?.name ?? 'Customer'} /><Row label="Returning to" value={o.hostel.name} /><Row label="Payment" value={`Paid ${cediExact(o.final_price!)}`} /></Card>
    </Screen>
  );
}
