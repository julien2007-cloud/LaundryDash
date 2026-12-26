import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { CampusMap } from '@/components/campus-map';
import type { Marker } from '@/components/map-types';
import { Face } from '@/components/private-photo';
import { ScalePhoto } from '@/components/scale-photo';
import { useAction } from '@/components/toast';
import {
  Back, Between, BigNumber, Button, Card, ChannelCards, ClothesTiles, ConfirmButton, Countdown, DoneScreen, H1, H2, Icon, ItemList, Line,
  ListRow, Loading, MapScreen, Notice, P, Person, Pill, Row, Screen, Square, Steps, T,
} from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useDraft } from '@/lib/draft';
import { cedi, cediExact, firstName, itemCount, kg, plural, range, time, total } from '@/lib/format';
import { rideMinutes, roadBetween } from '@/lib/roads';
import { call } from '@/lib/supabase';
import type { Channel, Order, Point, RiderOnMap } from '@/lib/types';
import { useUnreadChats } from '@/lib/use-chats';
import { useLive, useNow } from '@/lib/use-live';
import { useColor } from '@/lib/theme';

const home = () => router.dismissTo('/student');

export default function StudentOrder() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: o, error, reload } = useLive(`order-${id}`, () => call<Order>('get_order', { p_order: id }), [{ table: 'orders', filter: `id=eq.${id}` }]);
  if (!o) return <Loading error={error} onRetry={reload} />;
  const props = { o, reload };
  switch (o.status) {
    case 'requested': return <Waiting {...props} />;
    case 'no_rider': return <NoRider {...props} />;
    case 'placed': return o.trip?.arrived_at ? <HandOver {...props} /> : <Coming {...props} />;
    case 'picked_up':
    case 'at_laundry': return <AtLaundry {...props} />;
    case 'weight_check': return <WeightCheck {...props} />;
    case 'reweigh':
    case 'disputed': return <Reweigh {...props} />;
    case 'priced': return o.paid_at ? <Paid {...props} /> : <Pay {...props} />;
    case 'washing': return <Washing {...props} />;
    case 'ready': return <Ready {...props} />;
    case 'returning': return <Coming {...props} />;
    case 'delivered': return <Delivered {...props} />;
    case 'cancelled': return (
      <Screen back={home} title="Order cancelled" sub={`Order ${o.order_number} was cancelled. You have not been charged.`} footer={<Button title="Back to start" onPress={home} />}>
        <ClothesTiles items={o.items} />
      </Screen>
    );
  }
}
type Props = { o: Order; reload: () => Promise<void> };
const count = (o: Order) => plural(itemCount(o.items), 'item');

function Waiting({ o, reload }: Props) {
  const color = useColor();
  const { busy, run } = useAction();
  const now = useNow();
  const left = o.offer_expires_at ? Math.max(0, Math.ceil((Date.parse(o.offer_expires_at) - now) / 1000)) : 0;
  return (
    <MapScreen map={<CampusMap markers={[{ id: 'home', kind: 'home', label: o.hostel.name, ...point(o.hostel) }]} />} over={<Back onPress={home} />}>
      <Between><H1 size={26}>Waiting for a rider</H1>{left > 0 && <Pill bg={color.peach}>{`${left} s`}</Pill>}</Between>
      <P>{o.asked_riders === 1 ? `${o.laundry.name} has 1 free rider. Your order is placed when they accept.` : `Your order is placed when one of ${o.laundry.name}’s riders accepts.`}</P>
      <Card style={{ padding: 16 }}><Row label="Sent to" value={plural(o.asked_riders, 'rider')} /><Row label={`Order ${o.order_number}`} value={`${count(o)}, about ${kg(o.estimated_kg)}`} /></Card>
      <Button kind="soft" title="Cancel" busy={busy === 'cancel'} onPress={() => run('cancel', async () => { await call('cancel_order', { p_order: o.id }); await reload(); })} />
    </MapScreen>
  );
}

const listOf = (o: Order) => Object.fromEntries(o.items.filter((i) => i.quantity).map((i) => [i.item_id, i.quantity]));

function NoRider({ o }: Props) {
  const draft = useDraft();
  const { busy, run } = useAction();
  const again = () => run('again', async () => {
    const id = await call<string>('place_order', { p_laundry: o.laundry_id, p_items: o.items.map((i) => ({ item_id: i.item_id, quantity: i.quantity })), p_price_per_kg: o.price_per_kg, p_transport_fee: o.transport_fee, p_package: o.package_id });
    router.replace({ pathname: '/student/order/[id]', params: { id } });
  });
  return (
    <Screen back={home} title="No rider available" sub={`No ${o.laundry.name} rider could take it, so your order was not placed. You have not been charged.`}
      footer={<><Button title="Choose another laundry" onPress={() => { draft.replace(listOf(o)); home(); router.push('/student/laundries'); }} /><Button kind="soft" title={`Try ${o.laundry.name} again`} busy={busy === 'again'} onPress={again} /></>}>
      <H2>Your clothes are saved</H2>
      <ClothesTiles items={o.items} />
    </Screen>
  );
}

const point = (p: Point) => ({ lat: p.lat, lng: p.lng });

/** The rider on this order, with buttons to message and call them. Their number is there only while their trip is on. */
function Rider({ o, sub }: { o: Order; sub: string }) {
  const chats = useUnreadChats();
  const trip = o.trip;
  return <Person left={<Face name={trip?.rider_name} path={trip?.rider_photo} />} name={trip?.rider_name} phone={trip?.rider_phone} sub={sub} trip={trip?.id} unread={chats.find((c) => c.trip_id === trip?.id)?.unread} />;
}

/** The rider on the map, on the way to collect or to bring clothes back. */
function Coming({ o, reload }: Props) {
  const { busy, run } = useAction();
  const rider = o.trip?.rider_id;
  const back = o.status === 'returning';
  const { data: at } = useLive(rider ? `rider-${rider}` : null, () => {
    return call<RiderOnMap | null>('rider_on_map', { p_order: o.id });
  }, [{ table: 'rider_locations', filter: `rider_id=eq.${rider}` }]);
  const now = useNow();
  const fresh = at && now - Date.parse(at.updated_at) < 120000 ? at : null;
  // While the rider is going to another stop first, a line to this hall would be wrong.
  const road = fresh && !fresh.other_stop_first ? roadBetween(point(fresh), point(o.hostel), fresh.vehicle) : null;
  const markers: Marker[] = [
    { id: 'home', kind: 'home', label: o.hostel.name, ...point(o.hostel) },
    { id: 'shop', kind: 'shop', label: o.laundry.name, ...point(o.laundry) },
    ...(fresh ? [{ id: 'rider', kind: 'rider' as const, label: 'Your rider', ...point(fresh) }] : []),
  ];
  return (
    <MapScreen map={<CampusMap markers={markers} line={road?.points} />} over={<Back onPress={home} />}>
      <Between>
        <View style={{ flex: 1 }}><H1 size={26}>{back ? 'Your clean clothes are on the way' : 'Your rider is on the way'}</H1></View>
        {fresh && <Pill>{`${Math.max(1, fresh.minutes ?? rideMinutes(point(fresh), point(o.hostel), fresh.vehicle))} min`}</Pill>}
      </Between>
      <Steps at={back ? 3 : 0} />
      <Line />
      <Rider o={o} sub={back ? `Bringing order ${o.order_number}` : `Order ${o.order_number}`} />
      {fresh?.other_stop_first && <P>Your rider has another stop first. The time counts it.</P>}
      {!back && <P>Meet at the hall entrance.</P>}
      {!back && <ConfirmButton title="Cancel order" confirm="Yes, cancel this order" busy={busy === 'cancel'} onPress={() => run('cancel', async () => { await call('cancel_order', { p_order: o.id }); await reload(); })} />}
    </MapScreen>
  );
}

function HandOver({ o, reload }: Props) {
  const { busy, run } = useAction();
  const rider = firstName(o.trip?.rider_name);
  const answer = (p_agree: boolean) => run(p_agree ? 'yes' : 'no', async () => { await call('confirm_count', { p_order: o.id, p_agree }); await reload(); });
  const changed = o.items.some((i) => i.quantity !== i.ordered_quantity);
  const ask = o.count_sent_at && !o.count_confirmed_at;
  return (
    <Screen back={home} title="Your rider is here"
      footer={ask && <><Button title="Count is right, hand over" busy={busy === 'yes'} onPress={() => answer(true)} /><Button kind="soft" title="Count again" busy={busy === 'no'} onPress={() => answer(false)} /></>}>
      <BigNumber label={`Check that ${rider} has this number`} n={o.order_number} />
      <Rider o={o} sub="Your rider" />
      {o.count_confirmed_at ? (
        <Notice><T size={17} weight={700}>Count confirmed</T><T>Give your clothes to {rider}. The list is locked now.</T></Notice>
      ) : ask ? (
        <>
          <H2>{`${rider} counted ${count(o)}`}</H2>
          <ItemList items={o.items} showChanges />
          <P>{changed ? `Your price range is now ${range(o.estimated_low, o.estimated_high)}, for about ${kg(o.estimated_kg)}. ` : ''}Neither of you can change the count after this. {o.laundry.name}’s weight is checked against it.</P>
        </>
      ) : (
        <>
          <H2>{`Count your ${count(o)} together`}</H2>
          <ItemList items={o.items} />
          <P>{`When ${rider} sends the count, you confirm it here.`}</P>
        </>
      )}
    </Screen>
  );
}

function AtLaundry({ o }: Props) {
  const there = o.status === 'at_laundry';
  return (
    <Screen back={home} title={there ? `${o.laundry.name} has your clothes` : 'Your clothes are on the way'}
      sub={there ? 'They’re weighing them now. We’ll tell you the price as soon as it’s ready.' : `${firstName(o.trip?.rider_name)} is taking them to ${o.laundry.name}.`}>
      <Steps at={1} />
      {!there && o.trip?.rider_phone && <Rider o={o} sub="Your rider" />}
      <Card><Row label="Order number" value={String(o.order_number)} /><Row label="Items" value={String(itemCount(o.items))} /><Row label="Estimated weight" value={kg(o.estimated_kg)} /><Row label="Your price range" value={range(o.estimated_low, o.estimated_high)} /></Card>
    </Screen>
  );
}

const WeightBox = ({ label, value, hot }: { label: string; value: number; hot?: boolean }) => {
  const color = useColor();
  return (
  <Card bg={hot ? color.peach : color.soft} style={{ flex: 1, padding: 18, gap: 4 }}><T size={15} weight={500}>{label}</T><T size={34} weight={700}>{kg(value)}</T></Card>
);
};

function WeightCheck({ o, reload }: Props) {
  const { busy, run } = useAction();
  const w = o.weighing!;
  const price = cediExact(total(w.kg, o.price_per_kg, o.transport_fee));
  const answer = (p_approve: boolean) => run(p_approve ? 'yes' : 'no', async () => { await call('answer_weight_check', { p_order: o.id, p_approve }); await reload(); });
  const again = w.attempt > 1;
  return (
    <Screen back={home} title="Heavier than we estimated"
      sub="The price is above your range. Check the scale photo, then accept it or ask for a re-weigh."
      footer={<><Button title={again ? 'Ask Laundry Dash to decide' : 'Ask for a re-weigh'} busy={busy === 'no'} onPress={() => answer(false)} /><Button kind="soft" title={`Accept ${kg(w.kg)} and pay ${price}`} busy={busy === 'yes'} onPress={() => answer(true)} /></>}>
      <View style={{ flexDirection: 'row', gap: 8 }}><WeightBox label="Our estimate" value={o.estimated_kg} /><WeightBox label={`At ${o.laundry.name}`} value={w.kg} hot /></View>
      <ScalePhoto path={w.photo} height={240} />
      <Card><Row label={`Price at ${kg(w.kg)}`} value={price} /><Row label="Your price range" value={range(o.estimated_low, o.estimated_high)} /></Card>
      {again && <P>This is their second weighing.</P>}
    </Screen>
  );
}

function Reweigh({ o }: Props) {
  const ours = o.status === 'disputed';
  return (
    <Screen back={home} title={ours ? 'We’re checking the weight' : `${o.laundry.name} will weigh again`}
      sub={ours ? 'Laundry Dash is looking at both scale photos and will decide the weight. You pay nothing until then.' : 'You’ll get a new weight and photo. You pay nothing until then, and washing waits too.'}>
      <Card><Row label="Order number" value={String(o.order_number)} /><Row label="Estimated weight" value={kg(o.estimated_kg)} /><Row label="Last weighed" value={kg(o.weighing!.kg)} /><Row label="Payment" value="On hold" /></Card>
    </Screen>
  );
}

function Pay({ o, reload }: Props) {
  const color = useColor();
  const { settings } = useAuth();
  const { busy, run } = useAction();
  const [channel, setChannel] = useState<Channel>('mobile_money');
  const test = settings?.test_payments;
  const price = cediExact(o.final_price!);
  // A payment provider plugs in here: start its checkout, then its server message calls mark_paid.
  const pay = () => run('pay', async () => { await call('pay_test', { p_order: o.id, p_channel: channel }); await reload(); });
  return (
    <Screen back={home} title="Pay for your laundry" sub="Washing starts once you pay."
      footer={<Button title={`Pay ${price}`} disabled={!test} busy={busy === 'pay'} onPress={pay} />}>
      <Card bg={color.peach}>
        <Between><T size={17} weight={500}>Total</T>{o.final_price! <= o.estimated_high && <Pill bg={color.page}>{o.final_price! >= o.estimated_low ? 'In your range' : 'Below your range'}</Pill>}</Between>
        <T size={56} weight={700}>{price}</T>
        <Row label="Your price range" value={range(o.estimated_low, o.estimated_high)} />
        <Row label="Estimated weight" value={kg(o.estimated_kg)} />
        <Row label={`Weight at ${o.laundry.name}`} value={kg(o.final_kg!)} />
        <Row label={`${o.package_name}, ${cedi(o.price_per_kg)} per kg`} value={cediExact(o.service_amount!)} />
        <Row label="Pickup and return" value={cediExact(o.transport_fee)} />
      </Card>
      <H2>Pay with</H2>
      <ChannelCards value={channel} onChange={setChannel} />
      <Notice>{test ? <T>This is a test payment. No money is taken.</T> : <T>Payments in the app aren’t ready yet.</T>}</Notice>
      {o.weighing && <><H2>{`${o.laundry.name}’s scale photo`}</H2><ScalePhoto path={o.weighing.photo} height={180} /></>}
    </Screen>
  );
}

const Paid = ({ o }: Props) => (
  <DoneScreen back={home} title="You’ve paid" sub={`${o.laundry.name} will start washing soon.`} footer={<Button title="Back to start" onPress={home} />}>
    <Card><Row label="Order number" value={String(o.order_number)} /><Row label="Weight" value={kg(o.final_kg!)} /><Row label="Paid" value={cediExact(o.final_price!)} /></Card>
  </DoneScreen>
);

const Washing = ({ o }: Props) => {
  const color = useColor();
  return (
  <Screen back={home} title="Your clothes are being washed">
    <Countdown title="Ready in" start={o.wash_started_at!} end={o.wash_ends_at!} />
    <Steps at={2} />
    <Card><Row label="Laundry" value={o.laundry.name} /><Row label="Service" value={o.package_name} /><Row label="Order number" value={String(o.order_number)} /><Row label="Paid" value={cediExact(o.final_price!)} /></Card>
    <Card bg={color.ink} style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Icon name="bell" tone={color.white} />
      <View style={{ flex: 1 }}><T weight={700} tone={color.white}>We’ll tell you when they’re ready</T><T tone={color.onInk}>Then a {o.laundry.name} rider brings them back</T></View>
    </Card>
  </Screen>
);
};

const Ready = ({ o }: Props) => (
  <Screen back={home} title="Your clothes are clean" sub={o.trip?.kind === 'return' && o.trip.status === 'accepted' ? `${firstName(o.trip.rider_name)} is collecting them from ${o.laundry.name}.` : `We’re finding a ${o.laundry.name} rider to bring them back.`}>
    <Steps at={2} done />
    <ListRow left={<Square><Icon name="shop" /></Square>} title={o.laundry.name} sub={`Order ${o.order_number}, already paid`} />
    {o.trip?.kind === 'return' && o.trip.rider_phone && <Rider o={o} sub="Your rider" />}
  </Screen>
);

const Delivered = ({ o }: Props) => (
  <DoneScreen back={home} title="Your clothes are back" sub={`Delivered to ${o.hostel.name} at ${time(o.delivered_at!)}.`} footer={<OrderAgain o={o} />}>
    <ClothesTiles items={o.items} />
    <Card><Row label="Order number" value={String(o.order_number)} /><Row label="Laundry" value={o.laundry.name} /><Row label="Weight" value={kg(o.final_kg!)} /><Row label="Paid" value={cediExact(o.final_price!)} /></Card>
  </DoneScreen>
);
function OrderAgain({ o }: { o: Order }) {
  const draft = useDraft();
  return <Button title="Order again" onPress={() => { draft.replace(listOf(o)); home(); }} />;
}
