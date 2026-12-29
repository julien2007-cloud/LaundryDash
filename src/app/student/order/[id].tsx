import { router, useLocalSearchParams } from 'expo-router';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { AppState, Platform, View } from 'react-native';
import { CampusMap } from '@/components/campus-map';
import type { Marker } from '@/components/map-types';
import { Face } from '@/components/private-photo';
import { ScalePhoto } from '@/components/scale-photo';
import { ReportRow } from '@/components/help-rows';
import { Stars } from '@/components/stars';
import { useAction, useToast } from '@/components/toast';
import {
  Back, Between, BigNumber, Button, Card, ChannelCards, ClothesTiles, ConfirmButton, Countdown, DoneScreen, Field, H1, H2, Icon, ItemList, Line,
  ListRow, Loading, MapScreen, Notice, P, Person, Pill, Row, Screen, Square, Steps, T, Toggle, TotalRow,
} from '@/components/ui';
import { useAuth, useProfile } from '@/lib/auth';
import { useDraft } from '@/lib/draft';
import { cedi, cediExact, firstName, itemCount, kg, plural, range, time, total } from '@/lib/format';
import { rideMinutes, roadBetween } from '@/lib/roads';
import { ask, call } from '@/lib/supabase';
import type { Channel, Order, Point, RiderOnMap } from '@/lib/types';
import { useUnreadChats } from '@/lib/use-chats';
import { useLive, useNow } from '@/lib/use-live';
import { useShowMe } from '@/lib/use-rider-location';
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
    case 'cancelled': return <Cancelled {...props} />;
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
    const id = await call<string>('place_order', { p_laundry: o.laundry_id, p_items: o.items.map((i) => ({ item_id: i.item_id, quantity: i.quantity })), p_price_per_kg: o.price_per_kg, p_transport_fee: o.transport_fee, p_package: o.package_id, p_note: o.note });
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

function Cancelled({ o }: Props) {
  const back = o.refund && cediExact(o.refund.amount);
  return (
    <Screen back={home} title="Order cancelled" sub={`${o.cancel_note ? `Laundry Express cancelled order ${o.order_number}.` : `Order ${o.order_number} was cancelled.`}${back ? '' : ' You have not been charged.'}`} footer={<Button title="Back to start" onPress={home} />}>
      {o.cancel_note && <Card><T size={15} weight={600}>Why</T><T>{o.cancel_note}</T></Card>}
      {o.refund && <Notice><T size={17} weight={700}>{o.refund.sent ? `We sent your ${back} back` : `You get ${back} back`}</T><T>{o.refund.sent ? 'It can take a few days to show in your account.' : 'We are working on it and tell you when it is sent.'}</T></Notice>}
      <ClothesTiles items={o.items} />
      <ReportRow order={o.id} />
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
  const color = useColor();
  const { busy, run } = useAction();
  const rider = o.trip?.rider_id;
  const back = o.status === 'returning';
  const { data: at } = useLive(rider ? `rider-${rider}` : null, async () => {
    const place = await call<Omit<RiderOnMap, 'seen_at'> | null>('rider_on_map', { p_order: o.id });
    return { place: place && { ...place, seen_at: Date.now() - place.seconds_ago * 1000 } };
  }, [{ table: 'rider_locations', filter: `rider_id=eq.${rider}` }]);
  const [showMe, setShowMe] = useState(false);
  const me = useShowMe(o.id, showMe);
  const now = useNow();
  const age = at?.place ? now - at.place.seen_at : 0;
  const fresh = at?.place && age < 120000 ? at.place : null;
  // While the rider is going to another stop first, a line to this place would be wrong.
  const road = fresh && !fresh.other_stop_first ? roadBetween(point(fresh), point(o.hostel), fresh.vehicle) : null;
  const markers: Marker[] = [
    { id: 'home', kind: 'home', label: o.hostel.name, ...point(o.hostel) },
    { id: 'shop', kind: 'shop', label: o.laundry.name, ...point(o.laundry) },
    ...(fresh ? [{ id: 'rider', kind: 'rider' as const, label: 'Your rider', ...point(fresh) }] : []),
    ...(me.here && !me.far ? [{ id: 'me', kind: 'person' as const, label: 'You', ...me.here }] : []),
  ];
  return (
    <MapScreen map={<CampusMap markers={markers} line={road?.points} track />} over={<Back onPress={home} />}>
      <Between>
        <View style={{ flex: 1 }}><H1 size={26}>{back ? 'Your clean clothes are on the way' : 'Your rider is on the way'}</H1></View>
        {fresh && <Pill>{`${Math.max(1, fresh.minutes ?? rideMinutes(point(fresh), point(o.hostel), fresh.vehicle))} min`}</Pill>}
      </Between>
      <Steps at={back ? 3 : 0} />
      <Line />
      <Rider o={o} sub={back ? `Bringing order ${o.order_number}` : `Order ${o.order_number}`} />
      {at && !fresh && <P>{at.place ? `Your rider’s location stopped updating ${plural(Math.round(age / 60000), 'minute')} ago. You can still message or call them.` : 'Your rider shows on the map when their phone sends their location.'}</P>}
      {fresh?.other_stop_first && <P>Your rider has another stop first. The time counts it.</P>}
      <P>{`Meet your rider at the entrance of ${o.hostel.name}.`}</P>
      <ListRow left={<Square><Icon name="user" /></Square>} title="Share my location" sub="Only with this rider" right={<Toggle on={showMe} label="Share my location with this rider" onChange={setShowMe} />} />
      {showMe && me.denied && <T weight={600} tone={color.red}>Turn on location for Laundry Express in your phone settings.</T>}
      {me.here && !me.far && <P>Keep this page open so your rider can find you.</P>}
      {me.far && <P>{`You’re more than 1 km from ${o.hostel.name}, so your rider can’t see you yet.`}</P>}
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
      <ReportRow order={o.id} />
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
      footer={<><Button title={again ? 'Ask Laundry Express to decide' : 'Ask for a re-weigh'} busy={busy === 'no'} onPress={() => answer(false)} /><Button kind="soft" title={`Accept ${kg(w.kg)} and pay ${price}`} busy={busy === 'yes'} onPress={() => answer(true)} /></>}>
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
      sub={ours ? 'Laundry Express is looking at both scale photos and will decide the weight. You pay nothing until then.' : 'You’ll get a new weight and photo. You pay nothing until then, and washing waits too.'}>
      <Card><Row label="Order number" value={String(o.order_number)} /><Row label="Estimated weight" value={kg(o.estimated_kg)} /><Row label="Last weighed" value={kg(o.weighing!.kg)} /><Row label="Payment" value="On hold" /></Card>
      <ReportRow order={o.id} />
    </Screen>
  );
}

/** Paystack's answer about this order. `url` is its payment page. `test` means Paystack takes no real money yet. */
type Payment = { status: 'paid' | 'processing' | 'open'; test?: boolean; url?: string };

function Pay({ o, reload }: Props) {
  const color = useColor();
  const profile = useProfile();
  const { settings, refresh } = useAuth();
  const { busy, run } = useAction();
  const toast = useToast();
  const [channel, setChannel] = useState<Channel>('mobile_money');
  const [email, setEmail] = useState('');
  const [testKey, setTestKey] = useState(false);
  const online = Boolean(settings?.online_payments);
  const test = !online && Boolean(settings?.test_payments);
  const started = online && Boolean(o.payment_started);
  // Paystack sends every receipt by email.
  const needsEmail = online && !profile.receipt_email && !profile.verification?.email_verified_at;
  const price = cediExact(o.final_price!);

  // Asks once when the page opens. Once a payment has started, it keeps asking until it is paid. Coming back from Paystack's page asks at once.
  useEffect(() => {
    if (!online) return;
    const look = () => { ask<Payment>('paystack', { action: 'check', order: o.id }).then((r) => { setTestKey(Boolean(r.test)); if (r.status === 'paid') reload(); }, () => {}); };
    look();
    if (!started) return;
    const timer = setInterval(() => { if (AppState.currentState !== 'background') look(); }, 10000);
    const back = AppState.addEventListener('change', (s) => { if (s === 'active') look(); });
    return () => { clearInterval(timer); back.remove(); };
  }, [online, started, o.id, reload]);
  // On an iPhone, Paystack's page lies over the app. Close it when Paystack sends the person back, or when the money has arrived.
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const close = () => { WebBrowser.dismissBrowser().catch(() => {}); };
    const link = Linking.addEventListener('url', close);
    return () => { link.remove(); close(); };
  }, []);

  const pay = () => run('pay', async () => {
    if (!online) { await call('pay_test', { p_order: o.id, p_channel: channel }); return reload(); }
    const to = email.trim();
    if (needsEmail && !/^\S+@\S+\.\S+$/.test(to)) throw new Error('Enter an email address for your receipt');
    const r = await ask<Payment>('paystack', { action: 'start', order: o.id, channel, email: to || undefined, back: Linking.createURL(`/student/order/${o.id}`) });
    if (r.status === 'paid') return reload();
    if (!r.url) { toast('Your last payment is still going through. Wait a moment'); return; }
    if (Platform.OS === 'web') { window.location.assign(r.url); return; }
    await WebBrowser.openBrowserAsync(r.url);
    await Promise.all([reload(), refresh()]);
  });
  const again = () => run('check', async () => {
    const r = await ask<Payment>('paystack', { action: 'check', order: o.id });
    if (r.status === 'paid') await reload();
    else toast(r.status === 'processing' ? 'Your payment is still going through. Wait a moment' : 'Paystack has not received a payment yet');
  });
  return (
    <Screen back={home} title="Pay for your laundry" sub="Washing starts once you pay."
      footer={<><Button title={`Pay ${price}`} disabled={!online && !test} busy={busy === 'pay'} onPress={pay} />
        {started && <Button kind="soft" title="I’ve paid, check again" busy={busy === 'check'} onPress={again} />}</>}>
      {started && <Notice><T weight={600}>Waiting for your payment</T><T>If you have paid, this page changes by itself. If not, tap Pay to try again.</T></Notice>}
      <Card bg={color.peach}>
        <Between><T size={17} weight={500}>Total</T>{o.final_price! <= o.estimated_high && <Pill bg={color.page}>{o.final_price! >= o.estimated_low ? 'In your range' : 'Below your range'}</Pill>}</Between>
        <T size={56} weight={700}>{price}</T>
        <Row label="Your price range" value={range(o.estimated_low, o.estimated_high)} />
        <Row label="Estimated weight" value={kg(o.estimated_kg)} />
        <Row label={`Weight at ${o.laundry.name}`} value={kg(o.final_kg!)} />
        <Row label={`${o.package_name}, ${cedi(o.price_per_kg)} per kg`} value={cediExact(o.service_amount!)} />
        {o.discount_percent > 0 && <Row label="Discount, already taken off" value={`${o.discount_percent}%`} />}
        <Row label="Pickup and return" value={cediExact(o.transport_fee)} />
      </Card>
      <H2>Pay with</H2>
      <ChannelCards value={channel} onChange={setChannel} />
      {needsEmail && <Field label="Email for your receipt" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" maxLength={100} />}
      <Notice>{testKey ? <T>This is a test payment on Paystack’s page. No real money is taken.</T> : online ? <T>You pay on Paystack’s page, then come back here. You can use a card there too.</T> : test ? <T>This is a test payment. No money is taken.</T> : <T>Payments in the app aren’t ready yet.</T>}</Notice>
      {o.weighing && <><H2>{`${o.laundry.name}’s scale photo`}</H2><ScalePhoto path={o.weighing.photo} height={180} /></>}
    </Screen>
  );
}

const Paid = ({ o }: Props) => (
  <DoneScreen back={home} title="You’ve paid" sub={`${o.laundry.name} will start washing soon.`} footer={<Button title="Back to start" onPress={home} />}>
    <Card><Row label="Order number" value={String(o.order_number)} /><Row label="Weight" value={kg(o.final_kg!)} /><Row label="Paid" value={cediExact(o.final_price!)} /></Card>
    <ReportRow order={o.id} />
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
    <ReportRow order={o.id} />
  </Screen>
);
};

const Ready = ({ o }: Props) => (
  <Screen back={home} title="Your clothes are clean" sub={o.trip?.kind === 'return' && o.trip.status === 'accepted' ? `${firstName(o.trip.rider_name)} is collecting them from ${o.laundry.name}.` : `We’re finding a ${o.laundry.name} rider to bring them back.`}>
    <Steps at={2} done />
    <ListRow left={<Square><Icon name="shop" /></Square>} title={o.laundry.name} sub={`Order ${o.order_number}, already paid`} />
    {o.trip?.kind === 'return' && o.trip.rider_phone && <Rider o={o} sub="Your rider" />}
    <ReportRow order={o.id} />
  </Screen>
);

const DAY = 86400000;
const CHANNEL = { mobile_money: 'Mobile money', bank_transfer: 'Bank', other: 'Card' };
const date = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

function Delivered({ o, reload }: Props) {
  const now = useNow(false);
  const at = Date.parse(o.delivered_at!);
  return (
    <DoneScreen back={home} title="Your clothes are back" sub={`Delivered to ${o.hostel.name}${now - at < DAY ? ` at ${time(o.delivered_at!)}` : ` on ${date(o.delivered_at!)}`}.`} footer={<OrderAgain o={o} />}>
      {o.rating ? (
        <Card><T size={17} weight={700}>Your rating</T><Stars label={o.laundry.name} value={o.rating.laundry} size={24} />{o.rating.comment ? <T>{o.rating.comment}</T> : null}</Card>
      ) : now - at < 30 * DAY && <Rate o={o} reload={reload} />}
      <ClothesTiles items={o.items} />
      <Card>
        <T size={17} weight={700}>{`Receipt for order ${o.order_number}`}</T>
        <Row label="Laundry" value={o.laundry.name} />
        <Row label="Ordered" value={date(o.created_at)} />
        <Row label={`${o.package_name}, ${kg(o.final_kg!)}`} value={cediExact(o.service_amount!)} />
        {o.discount_percent > 0 && <Row label="Discount, already taken off" value={`${o.discount_percent}%`} />}
        <Row label="Pickup and return" value={cediExact(o.transport_fee)} />
        {o.payment_channel && <Row label="Paid with" value={CHANNEL[o.payment_channel]} />}
        <Line />
        <TotalRow label="Paid" size={22} value={cediExact(o.final_price!)} />
      </Card>
      <ReportRow order={o.id} />
    </DoneScreen>
  );
}
/** One rating for each order. The laundry's average shows when people choose a laundry. */
function Rate({ o, reload }: Props) {
  const color = useColor();
  const { busy, run } = useAction();
  const toast = useToast();
  const [laundry, setLaundry] = useState(0);
  const [rider, setRider] = useState(0);
  const [comment, setComment] = useState('');
  const send = () => run('rate', async () => {
    await call('rate_order', { p_order: o.id, p_laundry_stars: laundry, p_rider_stars: rider || null, p_comment: comment.trim() });
    toast('Thank you for your rating');
    await reload();
  });
  return (
    <Card>
      <T size={17} weight={700}>{`How was ${o.laundry.name}?`}</T>
      <Stars label={`Stars for ${o.laundry.name}`} value={laundry} onChange={setLaundry} />
      {laundry > 0 && (
        <>
          {o.trip?.rider_name && <><T size={17} weight={700}>{`And ${firstName(o.trip.rider_name)}, your rider?`}</T><Stars label="Stars for your rider" value={rider} onChange={setRider} /></>}
          <Field label="Comment, if you like" value={comment} onChangeText={setComment} multiline maxLength={500} />
          <T size={15} tone={color.muted}>{`${o.laundry.name} and Laundry Express see your comment. Other customers don’t.`}</T>
          <Button title="Send rating" busy={busy === 'rate'} onPress={send} />
        </>
      )}
    </Card>
  );
}
function OrderAgain({ o }: { o: Order }) {
  const draft = useDraft();
  return <Button title="Order again" onPress={() => { draft.replace(listOf(o)); home(); }} />;
}
