import { useKeepAwake } from 'expo-keep-awake';
import { useNavigation } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, Vibration, View } from 'react-native';
import { CampusMap } from '@/components/campus-map';
import type { Marker } from '@/components/map-types';
import { HoldNotice, HomeButtons } from '@/components/help-rows';
import { useAction, useToast } from '@/components/toast';
import { NextTurn } from '@/components/turns';
import {
  Between, BigNumber, Button, callPhone, Card, ClothesStrip, CodeInput, DoneScreen, H1, Icon, ListRow, Loading, Logo, MapScreen, Note, Notice, openChat, P, Person,
  Pill, Route, Row, Screen, Sheet, Square, T, Tick, Toggle,
} from '@/components/ui';
import { Parts } from './setup';
import { useAuth, useProfile } from '@/lib/auth';
import { distance, duration, firstName, plural, showPhone, time } from '@/lib/format';
import { checkInvite, joinLaundry, type Invite } from '@/lib/join';
import { rideMinutes, type Way } from '@/lib/roads';
import { arrivals, planRoute, taskAt, type Stop } from '@/lib/route';
import { call, supabase } from '@/lib/supabase';
import type { Offer, Point, RiderHome, Trip, UnreadChat, Vehicle } from '@/lib/types';
import { useUnreadChats } from '@/lib/use-chats';
import { useLive, useNow } from '@/lib/use-live';
import { askForLocation, useRiderLocation, type Weak } from '@/lib/use-rider-location';
import { useWay } from '@/lib/use-way';
import { useColor } from '@/lib/theme';

/** An order this rider did not get, and why. */
type Missed = { why: 'declined' | 'taken'; offer: Offer };

export default function Rider() {
  const profile = useProfile();
  const toast = useToast();
  const { busy, run } = useAction();
  const { data, error, reload } = useLive(`rider-${profile.id}`, () => call<RiderHome | { laundry: null }>('rider_home'), [
    { table: 'riders', filter: `id=eq.${profile.id}` },
    { table: 'trip_offers', filter: `rider_id=eq.${profile.id}` }, { table: 'trips', filter: `rider_id=eq.${profile.id}` },
  ]);
  const home = data?.laundry ? data : null;
  const [finished, setFinished] = useState<{ trip: Trip; at: string } | null>(null);
  const [missed, setMissed] = useState<Missed | null>(null);
  const riding = Boolean(home?.trips.length);
  const offer = home?.offers[0];
  /** The stop the rider chose to go to. */
  const [picked, setPicked] = useState<string | null>(null);
  /** After the last delivery, the rider can follow the map back to the laundry. No trip is on, so nobody else sees them. */
  const [goingBack, setGoingBack] = useState(false);
  const { here, denied, weak } = useRiderLocation(riding || goingBack || Boolean(offer), riding, (at) => (home ? arrivals(home, planRoute(home, at, picked), at) : {}));
  const expired = useCallback(() => { setMissed(null); reload(); }, [reload]);
  const navigation = useNavigation();
  useEffect(() => {
    if (!offer?.id) return;
    if (Platform.OS !== 'web') Vibration.vibrate([0, 400, 200, 400]);
    // The request shows on this screen, so a rider in a chat needs telling.
    if (!navigation.isFocused()) toast('You have a new order. Go back to answer it.');
  }, [offer?.id, navigation, toast]);
  if (data && !home) return <Join reload={reload} />;
  if (!home) return <Loading error={error} onRetry={reload} />;

  const answer = (o: Offer, yes: boolean) => run(yes ? 'yes' : 'no', async () => {
    const result = await call<string>('answer_offer', { p_offer: o.id, p_accept: yes });
    if (result === 'closed') toast('This request has closed');
    if (result === 'full') toast('You’re already carrying the most orders allowed');
    await reload();
    setMissed(result === 'taken' || result === 'declined' ? { why: result, offer: o } : null);
    if (result === 'accepted') setGoingBack(false);
  });

  const missedCard = missed && <MissedOrder missed={missed} home={home} onClose={() => setMissed(null)} />;
  return (
    <View style={{ flex: 1 }}>
      {finished ? (
        <DoneScreen title="Trip complete" sub={`Order ${finished.trip.order_number} is back with ${firstName(finished.trip.student)}.`} footer={<>
          <Button title={riding ? 'Next stop' : 'Back online'} onPress={() => setFinished(null)} />
          {!riding && <Button kind="soft" title={`Ride back to ${home.laundry.name}`} onPress={() => { setFinished(null); setGoingBack(true); }} />}
        </>}>
          <Card>
            {finished.trip.picked_up_at && <Row label="Picked up" value={time(finished.trip.picked_up_at)} />}
            {finished.trip.dropped_at && <Row label={`Dropped at ${home.laundry.name}`} value={time(finished.trip.dropped_at)} />}
            <Row label={`Returned to ${finished.trip.hostel.name}`} value={time(finished.at)} />
          </Card>
          <TripsToday n={home.trips_today} />
        </DoneScreen>
      ) : riding ? (
        <Riding home={home} here={here} picked={picked} setPicked={setPicked} denied={denied} weak={weak} reload={reload} onDelivered={(trip) => setFinished({ trip, at: new Date().toISOString() })} />
      ) : goingBack ? (
        <RideBack home={home} here={here} denied={denied} weak={weak} onDone={() => setGoingBack(false)} />
      ) : missedCard && home.setup_done ? (
        <MapScreen map={<CampusMap markers={[shopMarker(home)]} />}>{missedCard}</MapScreen>
      ) : home.setup_done ? (
        <Idle home={home} reload={reload} />
      ) : (
        <Parts />
      )}
      {(offer || (missedCard && (riding || goingBack) && !finished)) && (
        <View accessibilityViewIsModal style={{ position: 'absolute', inset: 0, backgroundColor: '#14141680', justifyContent: 'flex-end' }}>
          <Sheet>{offer ? <Request offer={offer} home={home} here={here} busy={busy} onAnswer={(yes) => answer(offer, yes)} onExpire={expired} /> : missedCard}</Sheet>
        </View>
      )}
    </View>
  );
}

const shopMarker = (home: RiderHome): Marker => ({ id: 'shop', kind: 'shop', label: home.laundry.name, lat: home.laundry.lat, lng: home.laundry.lng });
const TripsToday = ({ n }: { n: number }) => <Card style={{ borderRadius: 20 }}><Between><T size={17} weight={500}>Trips today</T><T size={32} weight={700}>{n}</T></Between></Card>;

function MissedOrder({ missed: { why, offer: o }, home, onClose }: { missed: Missed; home: RiderHome; onClose: () => void }) {
  const name = home.laundry.name;
  const still = home.is_online ? ' You’re still online.' : '';
  return (
    <>
      <H1 size={28}>{why === 'taken' ? 'Order already taken' : 'Order declined'}</H1>
      <P>{(why === 'taken' ? `Another ${name} rider accepted order ${o.order_number} first.`
        : o.asked_riders > 1 ? `${name}’s other riders can still accept it.` : `You were the only ${name} rider free for it.`) + still}</P>
      <Button title={home.trips.length ? 'Back to your ride' : 'Keep waiting'} onPress={onClose} />
    </>
  );
}

/** For a rider with no laundry: new, or removed since. */
function Join({ reload }: { reload: () => Promise<void> }) {
  const color = useColor();
  const profile = useProfile();
  const { refresh } = useAuth();
  const [code, setCode] = useState('');
  const [invite, setInvite] = useState<Invite | null>(null);
  const { busy, run } = useAction();
  const change = (next: string) => {
    if (next === code) return;
    setCode(next);
    setInvite(null);
    // Shows whose code it is. Each wrong code uses up one of 5 tries.
    // If this look-up fails, the rider can still tap Join, which checks the code itself.
    if (next.length === 6) run('check', async () => setInvite(await checkInvite(next).catch(() => null)));
  };
  const join = () => run('join', async () => {
    const problem = await joinLaundry(code);
    if (problem) throw new Error(problem);
    await Promise.all([refresh(), reload()]);
  });
  return (
    <Screen top={<><Logo /><HomeButtons /></>} title="Join your laundry" sub="Enter the 6-digit code your laundry gave you."
      footer={<Button title={invite?.laundry ? `Join ${invite.laundry}` : 'Join'} disabled={code.length < 6 || Boolean(invite?.problem)} busy={busy !== null} onPress={join} />}>
      <CodeInput label="Invite code" value={code} onChange={change} disabled={busy !== null} />
      {invite?.problem && <Notice><T weight={600}>{invite.problem}</T></Notice>}
      {invite?.laundry && <Card style={{ padding: 16 }}><ListRow left={<Square bg={color.tile}><Icon name="shop" /></Square>} title={invite.laundry} sub={invite.address} right={<Tick bg={color.ink} tone={color.white} />} /></Card>}
      <P>{`No code? Ask your laundry to add you as a rider with ${showPhone(profile.phone)}.`}</P>
      <P>Your laundry will be able to see your photo, Ghana Card and the other details you add.</P>
    </Screen>
  );
}

function Idle({ home, reload }: { home: RiderHome; reload: () => Promise<void> }) {
  const color = useColor();
  const { busy, run } = useAction();
  const on = home.is_online;
  const onHold = Boolean(useProfile().on_hold_at);
  const name = home.laundry.name;
  return (
    <MapScreen
      map={<CampusMap markers={[shopMarker(home)]} />}
      over={<Between><View style={{ backgroundColor: color.sheet, borderRadius: 24, paddingLeft: 10, paddingRight: 14, flexShrink: 1 }}><Logo /></View><HomeButtons /></Between>}
    >
      {onHold ? <HoldNotice /> : home.is_paused ? (
        <>
          <H1 size={28}>New orders are paused</H1>
          <P>{`${name} paused your new orders. Call ${name} to start again.`}</P>
          {home.laundry.phone ? <Button title={`Call ${name}`} onPress={() => callPhone(home.laundry.phone)} /> : null}
        </>
      ) : (
        <>
          <Between><H1 size={28}>{on ? 'You’re online' : 'You’re offline'}</H1><Toggle on={on} label="Online" disabled={busy === 'online'} onChange={(next) => run('online', async () => { if (next) await askForLocation(); await call('set_online', { p_online: next }); await reload(); })} /></Between>
          <P>{on ? `You ride for ${home.laundry.name}. Its new orders show up here. Keep the app open so you don’t miss one.` : `Go online to get orders from ${home.laundry.name}.`}</P>
          <TripsToday n={home.trips_today} />
        </>
      )}
    </MapScreen>
  );
}

type RequestProps = { offer: Offer; home: RiderHome; here: Point | null; busy: string | null; onAnswer: (yes: boolean) => void; onExpire: () => void };
function Request({ offer: o, home, here, busy, onAnswer, onExpire }: RequestProps) {
  const color = useColor();
  const now = useNow();
  const left = Math.max(0, Math.ceil((Date.parse(o.expires_at) - now) / 1000));
  useEffect(() => { if (left === 0) onExpire(); }, [left, onExpire]);
  const back = o.kind === 'return';
  const other = home.trips[0];
  const place = o.place;
  const ride = place && `${minutesTo(place, home.laundry, home.vehicle)} ride`;
  // From the place the rider is already going to, or from where they are now.
  const firstHall = other?.kind === 'pickup' && other.status === 'accepted' ? other.hostel : null;
  const away = !place ? '' : firstHall ? (firstHall.name === o.hostel ? 'same place' : `${minutesTo(firstHall, place, home.vehicle)} from ${firstHall.name}`) : here ? `${minutesTo(here, place, home.vehicle)} away` : '';
  const words = (...list: (string | null | undefined)[]) => list.filter(Boolean).join(', ') || undefined;
  const from = { title: o.hostel, sub: words(o.student, back ? ride : away) };
  const shop = { title: home.laundry.name, sub: back ? 'Clean clothes are ready' : other ? `Same laundry as order ${other.order_number}` : words('Your laundry', ride) };
  return (
    <>
      <Between><H1 size={28}>{back ? 'Return trip' : other ? 'Another order' : 'New order'}</H1><Pill bg={color.peach}>{`Order ${o.order_number}`}</Pill></Between>
      <P>{other ? `You already have order ${other.order_number}. You can carry both.` : o.asked_riders > 1 ? `Sent to ${o.asked_riders} ${home.laundry.name} riders. The first to accept gets it.` : 'Sent only to you.'}</P>
      <Route from={back ? shop : from} to={back ? from : shop} />
      <ClothesStrip items={o.items} />
      <T weight={600} center>{left} seconds to answer</T>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button kind="soft" title="Decline" label={`Decline order ${o.order_number}`} busy={busy === 'no'} onPress={() => onAnswer(false)} style={{ flex: 1 }} />
        <Button title="Accept" label={`Accept order ${o.order_number}`} busy={busy === 'yes'} onPress={() => onAnswer(true)} style={{ flex: 1 }} />
      </View>
    </>
  );
}

/** Over a trip's map: the button that starts the ride, then the next turn. The panel is shorter while riding, to leave room for the map. */
function RideTop({ to, way, following, onChange }: { to: string; way: Way; following: boolean; onChange: (on: boolean) => void }) {
  const [loud, setLoud] = useState(true);
  if (!following) return <Button title={`Start ride to ${to}`} onPress={() => onChange(true)} />;
  return <NextTurn way={way} to={to} loud={loud} onLoud={setLoud} onWhole={() => onChange(false)} />;
}

const minutesTo = (here: Point, to: Point, vehicle?: Vehicle | null) => duration(rideMinutes(here, to, vehicle));
/** What is left of a `way` that starts at the rider. Nothing while Google works it out. */
const timeLeft = (way: Way) => (way.minutes === null ? undefined : duration(Math.max(1, Math.round(way.minutes))));
const Left = ({ way }: { way: Way }) => timeLeft(way) && <Pill>{`${timeLeft(way)}, ${distance(way.metres)}`}</Pill>;

/** Says why the map has no exact place for the rider. A wrong place would be worse than none. */
function PlaceNote({ here, denied, weak }: { here: Point | null; denied: boolean; weak: Weak | null }) {
  const color = useColor();
  if (denied) return null;
  if (weak === 'rough') return <T weight={600} tone={color.red}>Your phone only gives a rough place. Turn on Precise location for Laundry Express in your phone settings.</T>;
  if (weak) return <T weight={600} tone={color.red}>Your phone can’t find your exact place. Move into the open, away from tall buildings.</T>;
  return here ? null : <P>Finding your exact place. This takes a few seconds.</P>;
}

/** The empty ride back to the laundry after the last delivery. */
function RideBack({ home, here, denied, weak, onDone }: { home: RiderHome; here: Point | null; denied: boolean; weak: Weak | null; onDone: () => void }) {
  const color = useColor();
  useKeepAwake(undefined, { suppressDeactivateWarnings: true });
  const [following, setFollowing] = useState(true);
  const { laundry, vehicle } = home;
  const way = useWay([...(here ? [here] : []), laundry], vehicle);
  const markers: Marker[] = [{ ...shopMarker(home), ...(here && { note: timeLeft(way) }) }, ...(here ? [{ id: 'rider', kind: 'rider' as const, label: 'You', vehicle, ...way.start }] : [])];
  return (
    <MapScreen map={<CampusMap markers={markers} line={way.line} walks={way.walks} google={way.google} track follow={following} />}
      over={<RideTop to={laundry.name} way={way} following={following} onChange={setFollowing} />}>
      <Between><View style={{ flex: 1 }}><H1 size={26}>{`Back to ${laundry.name}`}</H1></View>{here && <Left way={way} />}</Between>
      {denied && <T weight={600} tone={color.red}>Turn on location for Laundry Express in your phone settings.</T>}
      <PlaceNote here={here} denied={denied} weak={weak} />
      {way.warning && <P>{way.warning}</P>}
      <Button title="I’m back" onPress={onDone} />
    </MapScreen>
  );
}

/** Where the customer on this trip is, if they chose to show it. The server hides a place older than two minutes. */
function useCustomerPlace(trip: string | null) {
  const { data } = useLive(trip && `customer-${trip}`, async () => {
    const { data: place, error } = await supabase.from('customer_places').select('lat, lng').eq('trip_id', trip!).maybeSingle<Point>();
    if (error) throw error;
    return { place };
  }, [{ table: 'customer_places', filter: `trip_id=eq.${trip}` }]);
  return data?.place ?? null;
}

/** The student on a trip, with buttons to message and call them. */
const Student = ({ t, chats, sub }: { t: Trip; chats: UnreadChat[]; sub: string }) =>
  <Person name={t.student} phone={t.student_phone} sub={sub} trip={t.id} unread={chats.find((c) => c.trip_id === t.id)?.unread} />;
/** Messages from students who are not already on the screen, when the rider carries two orders. */
function NewMessages({ chats, except = [] }: { chats: UnreadChat[]; except?: Trip[] }) {
  const color = useColor();
  return chats.filter((c) => !except.some((t) => t.id === c.trip_id)).map((c) => (
    <Pressable key={c.trip_id} accessibilityRole="button" onPress={() => openChat(c.trip_id)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, borderRadius: 20, paddingHorizontal: 16, backgroundColor: color.peach, opacity: pressed ? 0.7 : 1 })}>
      <Icon name="chat" size={22} /><T weight={600} style={{ flex: 1 }}>{`New message from ${firstName(c.name)}, order ${c.order_number}`}</T><Icon name="chev" size={18} />
    </Pressable>
  ));
}

type RidingProps = { picked: string | null; setPicked: (key: string | null) => void; home: RiderHome; here: Point | null; denied: boolean; weak: Weak | null; reload: () => Promise<void>; onDelivered: (t: Trip) => void };
function Riding({ home, here, picked, setPicked, denied, weak, reload, onDelivered }: RidingProps) {
  const color = useColor();
  const { vehicle } = home;
  // A locked phone stops sending the rider's place.
  useKeepAwake(undefined, { suppressDeactivateWarnings: true });
  useEffect(() => () => setPicked(null), [setPicked]);
  const [atMap, setAtMap] = useState(false);
  /** Stays on from stop to stop, so the map goes on to the laundry after a pickup. */
  const [following, setFollowing] = useState(false);
  const { busy, run } = useAction();
  /** The orders the rider has started a route for. A new order shows the route again. */
  const [started, setStarted] = useState('');
  const chats = useUnreadChats();
  const stops = planRoute(home, here, picked);
  const stop = stops.find((s) => s.key === picked && s.ready) ?? stops[0];
  const [trip] = stop.trips;
  const customer = useCustomerPlace(stop.atLaundry ? null : trip.id);
  const orders = home.trips.map((t) => t.id).sort().join();
  const way = useWay([...(here ? [here] : []), stop.at], vehicle);
  const step = (t: Trip, p_step: string) => call('update_trip', { p_trip: t.id, p_step });

  if (!stop.atLaundry && trip.kind === 'pickup' && trip.arrived_at && !atMap) return <Collect key={trip.id} trip={trip} next={stops.find((s) => s.key !== trip.id)?.name ?? home.laundry.name} reload={reload} chats={chats} onBack={() => setAtMap(true)} onCollected={() => setFollowing(true)} />;

  if (home.trips.length > 1 && stops.length > 1 && started !== orders) return <YourRoute vehicle={home.vehicle} chats={chats} stops={stops} here={here} orders={home.trips.length} onStart={() => { setPicked(stops[0].key); setStarted(orders); setFollowing(true); }} />;

  const drops = stop.trips.filter((t) => t.kind === 'pickup' && t.status === 'collected');
  const collects = stop.trips.filter((t) => t.kind === 'return');
  const markers: Marker[] = [
    ...stops.map((s) => ({ id: s.key, kind: s.atLaundry ? 'shop' as const : 'home' as const, label: s.name, lat: s.at.lat, lng: s.at.lng, ...(here && s === stop && { note: timeLeft(way) }) })),
    ...(customer ? [{ id: 'customer', kind: 'person' as const, label: firstName(trip.student), ...customer }] : []),
    ...(here ? [{ id: 'rider', kind: 'rider' as const, label: 'You', vehicle, ...way.start }] : []),
  ];
  const title = !stop.atLaundry ? (trip.kind === 'pickup' ? `Pick up at ${stop.name}` : `Return to ${stop.name}`) : drops.length ? `Drop off at ${stop.name}` : `Collect at ${stop.name}`;
  return (
    <MapScreen map={<CampusMap markers={markers} line={way.line} walks={way.walks} google={way.google} track follow={following} />}
      over={<RideTop key={stop.key} to={stop.name} way={way} following={following} onChange={setFollowing} />}>
      <Between><View style={{ flex: 1 }}><H1 size={26}>{title}</H1></View>{here && <Left way={way} />}</Between>
      {denied && <T weight={600} tone={color.red}>Turn on location for Laundry Express so the customer can see you coming.</T>}
      <PlaceNote here={here} denied={denied} weak={weak} />
      {way.warning && <P>{way.warning}</P>}
      {customer && <P>{`${firstName(trip.student)} is showing you where they are. Look for them on the map.`}</P>}
      {!following && !stop.atLaundry && !denied && !trip.arrived_at && <P>{`${firstName(trip.student)} sees you on their map while this app is open.`}</P>}
      {home.trips.length > 1 && stops.length > 1 && <StopList stops={stops} at={stop.key} onPick={setPicked} />}
      <NewMessages chats={chats} except={stop.trips} />
      {!stop.atLaundry && <Student t={trip} chats={chats} sub={`Order ${trip.order_number}`} />}
      {!stop.atLaundry && <Note from={trip.student ?? 'the customer'} note={trip.note} />}
      {!stop.atLaundry && trip.kind === 'pickup' && trip.arrived_at && <Button title="Collect the clothes" onPress={() => setAtMap(false)} />}
      {!stop.atLaundry && trip.kind === 'pickup' && !trip.arrived_at && <Button title="I’ve arrived" busy={busy === 'arrived'} onPress={() => run('arrived', async () => { await step(trip, 'arrived'); setAtMap(false); await reload(); })} />}
      {!stop.atLaundry && trip.kind === 'return' && <Button title="Delivered" busy={busy === 'done'} onPress={() => run('done', async () => { await step(trip, 'done'); onDelivered(trip); await reload(); })} />}
      {stop.atLaundry && drops.length > 0 && (
        <>
          {drops.map((t) => <Student key={t.id} t={t} chats={chats} sub={`Order ${t.order_number}`} />)}
          <P>{drops.length > 1 ? 'Stop the ride once the laundry has both bags.' : 'Stop the ride once the laundry has the bag.'}</P>
          <Button title="Stop ride" busy={busy === 'drop'} onPress={() => run('drop', async () => { try { for (const t of drops) await step(t, 'done'); } finally { await reload(); } })} />
        </>
      )}
      {stop.atLaundry && drops.length === 0 && collects.map((t) => (
        <View key={t.id} style={{ gap: 12 }}>
          <Student t={t} chats={chats} sub={`Order ${t.order_number}`} />
          <P>Check that the bag has number {t.order_number}.</P>
          <Button title="Collected, start ride" label={`Collected order ${t.order_number}`} busy={busy === t.id} onPress={() => run(t.id, async () => { await step(t, 'collected'); setFollowing(true); await reload(); })} />
        </View>
      ))}
    </MapScreen>
  );
}

/** Two orders at once: every stop in order, before setting off. */
function YourRoute({ stops, here, orders, chats, vehicle, onStart }: { vehicle?: Vehicle | null; chats: UnreadChat[]; stops: Stop[]; here: Point | null; orders: number; onStart: () => void }) {
  const color = useColor();
  const way = useWay([...(here ? [here] : []), ...stops.map((s) => s.at)], vehicle);
  const markers: Marker[] = [
    ...stops.map((s, i) => ({ id: s.key, kind: s.atLaundry ? 'shop' as const : 'home' as const, label: `${i + 1}. ${s.name}`, lat: s.at.lat, lng: s.at.lng })),
    ...(here ? [{ id: 'rider', kind: 'rider' as const, label: 'You', vehicle, ...way.start }] : []),
  ];
  return (
    <MapScreen map={<CampusMap markers={markers} line={way.line} walks={way.walks} google={way.google} />}>
      <Between><H1 size={28}>Your route</H1><Pill bg={color.peach}>{plural(orders, 'order')}</Pill></Between>
      <NewMessages chats={chats} />
      <StopList stops={stops} at={stops[0].key} />
      <Button title="Start ride" onPress={onStart} />
    </MapScreen>
  );
}
/** Numbered stops. With `onPick`, the rider can go to another one that is ready. */
function StopList({ stops, at, onPick }: { stops: Stop[]; at: string; onPick?: (key: string) => void }) {
  const color = useColor();
  return (
    <View style={{ gap: 4 }}>
      {stops.map((s, i) => (
        <ListRow key={s.key} onPress={onPick && s.ready ? () => onPick(s.key) : undefined} label={`Go to ${s.name}`} left={<Square size={44} bg={s.key === at ? color.orange : color.soft}>{i + 1}</Square>} title={s.name} sub={taskAt(s)} />
      ))}
    </View>
  );
}

/** At the pickup place: check the order number with the student and take the bag. */
function Collect({ trip, next, reload, chats, onBack, onCollected }: { chats: UnreadChat[]; trip: Trip; next: string; reload: () => Promise<void>; onBack: () => void; onCollected: () => void }) {
  const { busy, run } = useAction();
  const student = firstName(trip.student);
  return (
    <Screen back={onBack} title={`Collect order ${trip.order_number}`}
      footer={<Button title={`Collected, go to ${next}`} busy={busy === 'go'} onPress={() => run('go', async () => { await call('update_trip', { p_trip: trip.id, p_step: 'collected' }); onCollected(); await reload(); })} />}>
      <BigNumber label={`Check that ${student} has this number`} n={trip.order_number} />
      <NewMessages chats={chats} except={[trip]} />
      <Student t={trip} chats={chats} sub={trip.hostel.name} />
      <Note from={trip.student ?? 'the customer'} note={trip.note} />
      <P>{`Take the bag from ${student}, then tap the button below.`}</P>
    </Screen>
  );
}
