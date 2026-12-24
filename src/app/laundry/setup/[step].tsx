import * as Location from 'expo-location';
import { router, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { CampusMap } from '@/components/campus-map';
import { LaundryPhoto } from '@/components/laundry-photo';
import { useAction } from '@/components/toast';
import { Button, Card, ChannelCards, ConfirmButton, Field, H2, Icon, Line, ListRow, Loading, Notice, P, RoundButton, Row, Screen, Select, Square, T, Tick, type IconName } from '@/components/ui';
import { cedi, cediExact, clock, ghanaPhone, hours, parseCedi, plural, showPhone, total } from '@/lib/format';
import { chooseFile, choosePhotos, takePhoto, uploadPhoto, type Photo, type Upload } from '@/lib/photo';
import { call, supabase } from '@/lib/supabase';
import type { Channel, LaundrySetup, Package, SetupStep } from '@/lib/types';
import { useLaundrySetup } from '@/lib/use-laundry-setup';
import { useColor } from '@/lib/theme';

const ORDER: SetupStep[] = ['details', 'prices', 'photos', 'documents', 'identity', 'payout'];
type Props = { data: LaundrySetup; reload: () => Promise<void> };

export default function Step() {
  const { step } = useLocalSearchParams<{ step: SetupStep }>();
  const { data, error, reload } = useLaundrySetup();
  if (!data) return <Loading error={error} onRetry={reload} />;
  const props = { data, reload };
  switch (step) {
    case 'details': return <Details {...props} />;
    case 'prices': return <Prices {...props} />;
    case 'photos': return <Photos {...props} />;
    case 'documents': return <Documents {...props} />;
    case 'identity': return <Identity {...props} />;
    default: return <Payout {...props} />;
  }
}

/** One page of the setup. Saves, then opens the next page, or goes back once the laundry is approved. */
function Page({ step, title, sub, data, save, children }: { step: SetupStep; title: string; sub?: string; data: LaundrySetup; save?: () => Promise<unknown>; children: ReactNode }) {
  const color = useColor();
  const { busy, run } = useAction();
  const active = data.laundry.status === 'active';
  const at = ORDER.indexOf(step);
  const done = () => run('save', async () => {
    await save?.();
    const next = ORDER[at + 1];
    if (active || !next) router.dismissTo('/laundry/setup');
    else router.replace({ pathname: '/laundry/setup/[step]', params: { step: next } });
  });
  return (
    <Screen back={() => router.dismissTo('/laundry/setup')} top={active ? undefined : <T weight={600} tone={color.muted}>Step {at + 1} of 6</T>} title={title} sub={sub}
      footer={<Button title={active ? 'Save' : ORDER[at + 1] ? 'Continue' : 'Finish'} busy={busy === 'save'} onPress={done} />}>
      {active && at >= 3 && <Notice><T weight={600}>Changes here need our approval again</T><T>Your laundry closes to new orders until we have checked them.</T></Notice>}
      {children}
    </Screen>
  );
}
const Pair = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>{children}</View>;

// ── 1. Name, place and hours ──
const DAYS: [number, string, string][] = [[1, 'M', 'Monday'], [2, 'T', 'Tuesday'], [3, 'W', 'Wednesday'], [4, 'T', 'Thursday'], [5, 'F', 'Friday'], [6, 'S', 'Saturday'], [0, 'S', 'Sunday']];
const TIMES = Array.from({ length: 48 }, (_, i) => {
  const t = `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`;
  return [t, clock(t)] as const;
});

function Details({ data }: Props) {
  const color = useColor();
  const l = data.laundry;
  const [f, setF] = useState({ name: l.name, phone: showPhone(l.phone), address: l.address, gps_address: l.gps_address });
  const [at, setAt] = useState(l.lat !== null && l.lng !== null ? { lat: l.lat, lng: l.lng } : null);
  const [days, setDays] = useState(l.open_days);
  const [opens, setOpens] = useState(l.opens_at?.slice(0, 5) ?? '08:00');
  const [closes, setCloses] = useState(l.closes_at?.slice(0, 5) ?? '20:00');
  const { busy, run } = useAction();
  const set = (key: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [key]: v }));
  const locate = () => run('here', async () => {
    const { granted } = await Location.requestForegroundPermissionsAsync();
    if (!granted) throw new Error('Allow location for Laundry Dash in your phone settings');
    const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    setAt({ lat: coords.latitude, lng: coords.longitude });
  });
  const save = async () => {
    const phone = ghanaPhone(f.phone);
    if (!f.name.trim()) throw new Error('Enter the name of your laundry');
    if (!phone) throw new Error('Enter a Ghana phone number, like 020 000 0198');
    if (!f.address.trim()) throw new Error('Enter your address');
    if (!/^[A-Za-z][A-Za-z0-9]-?\d{3,4}-?\d{4}$/.test(f.gps_address.trim())) throw new Error('Enter your GhanaPost GPS address, like AK-000-0000');
    if (!at) throw new Error('Set your place on the map');
    if (!days.length) throw new Error('Choose the days you open');
    if (closes <= opens) throw new Error('Closing time must be after opening time');
    await call('save_laundry', { p: { ...f, phone: showPhone(phone), ...at, open_days: days, opens_at: opens, closes_at: closes } });
  };
  return (
    <Page step="details" data={data} save={save} title="Your laundry" sub="Students see your name, address and hours.">
      <View style={{ gap: 10 }}>
        <Field label="Laundry name" value={f.name} onChangeText={set('name')} maxLength={60} />
        <Field label="Business phone number" value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" />
        <Field label="Address" value={f.address} onChangeText={set('address')} maxLength={200} />
        <Field label="GhanaPost GPS address" placeholder="AK-000-0000" value={f.gps_address} onChangeText={set('gps_address')} autoCapitalize="characters" autoCorrect={false} />
      </View>
      <H2>Place on the map</H2>
      {at && <View style={{ height: 170, borderRadius: 24, overflow: 'hidden', marginTop: -8 }}><CampusMap key={`${at.lat},${at.lng}`} markers={[{ id: 'shop', kind: 'shop', label: f.name, ...at }]} /></View>}
      <View style={{ gap: 8, marginTop: -8 }}>
        <P>{at ? 'Your riders are sent here. Do this again if the pin is wrong.' : 'Stand at your laundry and tap the button. Your riders are sent here.'}</P>
        <Button kind="soft" title={at ? 'Set it again' : 'I’m at my laundry now'} busy={busy === 'here'} onPress={locate} />
      </View>
      <H2>Opening hours</H2>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: -8 }}>
        {DAYS.map(([d, letter, name]) => {
          const on = days.includes(d);
          return (
            <Pressable key={d} accessibilityRole="checkbox" accessibilityLabel={name} accessibilityState={{ checked: on }} hitSlop={2} onPress={() => setDays(on ? days.filter((x) => x !== d) : [...days, d])}
              style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? color.ink : color.soft }}>
              <T weight={600} tone={on ? color.white : color.muted}>{letter}</T>
            </Pressable>
          );
        })}
      </View>
      <Pair>
        <Select style={{ flex: 1 }} label="Opens" options={TIMES} value={opens} placeholder="Choose" onChange={setOpens} />
        <Select style={{ flex: 1 }} label="Closes" options={TIMES} value={closes} placeholder="Choose" onChange={setCloses} />
      </Pair>
    </Page>
  );
}

// ── 2. Prices ──
const cediText = (p: number | null) => (p === null ? '' : (p / 100).toFixed(2));
const readHours = (text: string) => {
  const h = Number(text.replace(',', '.'));
  if (!(h >= 0.25 && h <= 48)) throw new Error('Enter a washing time between 0.25 and 48 hours');
  return Math.round(h * 60);
};
const readPrice = (text: string) => {
  const p = parseCedi(text);
  if (p === null || p < 100 || p > 100000) throw new Error('Enter a price per kg between GH₵1 and GH₵1,000');
  return p;
};

function Prices({ data, reload }: Props) {
  const color = useColor();
  const l = data.laundry;
  const [price, setPrice] = useState(cediText(l.price_per_kg));
  const [fee, setFee] = useState(l.price_per_kg === null ? '' : cediText(l.transport_fee));
  const [time, setTime] = useState(String(l.wash_minutes / 60));
  const [editing, setEditing] = useState<Package | 'new' | null>(null);
  const p = parseCedi(price);
  const t = parseCedi(fee);
  const pays = p !== null && t !== null ? total(3, p, t) : null;
  const ours = pays === null ? 0 : Math.round(((data.commission_on_transport ? pays : pays - t!) * data.commission_percent) / 100);
  const save = async () => {
    const price_per_kg = readPrice(price);
    if (t === null || t > 50000) throw new Error('Enter your transport fee. Use 0 if pickup and return are free');
    if (editing) throw new Error('Save or close the package first');
    await call('save_laundry', { p: { price_per_kg, transport_fee: t, wash_minutes: readHours(time) } });
  };
  return (
    <Page step="prices" data={data} save={save} title="Prices and packages" sub="Transport is pickup and return. Orders already placed keep their price.">
      <View style={{ gap: 10 }}>
        <Pair>
          <View style={{ flex: 1 }}><Field label="Price per kg, GH₵" placeholder="15.00" value={price} onChangeText={setPrice} keyboardType="decimal-pad" /></View>
          <View style={{ flex: 1 }}><Field label="Transport, GH₵" placeholder="10.00" value={fee} onChangeText={setFee} keyboardType="decimal-pad" /></View>
        </Pair>
        <Field label="Hours to wash and fold one order" value={time} onChangeText={setTime} keyboardType="decimal-pad" />
      </View>
      <H2>Your packages</H2>
      <Card style={{ marginTop: -8 }}>
        <ListRow title="Wash and fold" sub="Your price per kg" right={<T weight={600}>{p ? cedi(p) : '–'}</T>} />
        {data.packages.map((k) => (
          <View key={k.id} style={{ gap: 12 }}>
            <Line />
            <ListRow title={k.name} sub={`Ready in ${hours(k.wash_minutes)}`} right={<><T weight={600}>{cedi(k.price_per_kg)} per kg</T><Icon name="chev" size={18} /></>} label={`Change ${k.name}`} onPress={() => setEditing(k)} />
          </View>
        ))}
      </Card>
      {editing ? <PackageForm key={editing === 'new' ? 'new' : editing.id} old={editing === 'new' ? null : editing} reload={reload} onClose={() => setEditing(null)} />
        : <Button kind="soft" title="Add a package" onPress={() => setEditing('new')} />}
      {pays !== null && (
        <Card bg={color.peach}>
          <Row label="Student pays for 3 kg" value={cediExact(pays)} />
          <Row label={`You receive after our ${data.commission_percent}%`} value={cediExact(pays - ours)} />
        </Card>
      )}
    </Page>
  );
}

function PackageForm({ old, reload, onClose }: { old: Package | null; reload: () => Promise<void>; onClose: () => void }) {
  const color = useColor();
  const [name, setName] = useState(old?.name ?? '');
  const [price, setPrice] = useState(cediText(old?.price_per_kg ?? null));
  const [time, setTime] = useState(old ? String(old.wash_minutes / 60) : '');
  const { busy, run } = useAction();
  const save = () => run('save', async () => {
    if (!name.trim()) throw new Error('Give the package a name, like Wash and iron');
    await call('save_package', { p_id: old?.id ?? null, p_name: name, p_price_per_kg: readPrice(price), p_wash_minutes: readHours(time) });
    await reload();
    onClose();
  });
  const remove = () => run('remove', async () => { await call('remove_package', { p_id: old!.id }); await reload(); onClose(); });
  return (
    <View style={{ gap: 10, borderWidth: 2, borderColor: color.ink, borderRadius: 28, padding: 14 }}>
      <Field label="Package name" placeholder="Wash and iron" value={name} onChangeText={setName} maxLength={40} autoFocus={!old} />
      <Pair>
        <View style={{ flex: 1 }}><Field label="Price, GH₵" placeholder="20.00" value={price} onChangeText={setPrice} keyboardType="decimal-pad" /></View>
        <View style={{ flex: 1 }}><Field label="Hours" placeholder="8" value={time} onChangeText={setTime} keyboardType="decimal-pad" /></View>
      </Pair>
      <P>The full price per kg for this package, with washing.</P>
      <Button title="Save package" busy={busy === 'save'} onPress={save} />
      {old && <ConfirmButton title="Remove package" confirm="Yes, remove it" busy={busy === 'remove'} onPress={remove} />}
      <Button kind="soft" title="Close" onPress={onClose} />
    </View>
  );
}

// ── 3. Photos of the building ──
function Photos({ data, reload }: Props) {
  const color = useColor();
  const { busy, run } = useAction();
  const { photos, laundry: l } = data;
  const room = 5 - photos.length;
  const add = (name: string, pick: () => Promise<Photo[]>) => run(name, async () => {
    try {
      for (const photo of await pick()) {
        const p_photo = await uploadPhoto('laundry-photos', l.id, `building-${Math.random().toString(36).slice(2, 8)}`, photo);
        await call('add_laundry_photo', { p_photo });
      }
    } finally { await reload(); }
  });
  const remove = (path: string) => run(path, async () => {
    await call('remove_laundry_photo', { p_photo: path });
    await supabase.storage.from('laundry-photos').remove([path]);
    await reload();
  });
  const save = async () => { if (photos.length < 4) throw new Error(`Add ${plural(4 - photos.length, 'more photo')}`); };
  return (
    <Page step="photos" data={data} save={save} title="Photos of your building" sub="Add 4 or 5. Students see them when they choose a laundry.">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {photos.map((path, i) => (
          <View key={path} style={{ width: i ? '48%' : '100%', flexGrow: 1 }}>
            <LaundryPhoto path={path} name={`${l.name}, ${i + 1}`} style={{ height: i ? 130 : 210, borderRadius: 24 }} />
            <View style={{ position: 'absolute', right: 10, top: 10, borderRadius: 24, backgroundColor: color.tile }}><RoundButton size={36} icon="close" label={`Remove photo ${i + 1}`} onPress={() => remove(path)} /></View>
            {i === 0 && <View style={{ position: 'absolute', left: 14, bottom: 12, borderRadius: 16, backgroundColor: color.ink, paddingHorizontal: 12, paddingVertical: 5 }}><T size={14} weight={600} tone={color.white}>Main photo</T></View>}
          </View>
        ))}
        {!photos.length && (
          <View style={{ width: '100%', height: 210, borderRadius: 24, borderWidth: 2, borderStyle: 'dashed', borderColor: color.border, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
            <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: color.orange, alignItems: 'center', justifyContent: 'center' }}><Icon name="cam" tone={color.onOrange} /></View>
            <T weight={600}>Start with the front of the building</T>
          </View>
        )}
      </View>
      {room > 0 ? (
        <Pair>
          <Button style={{ flex: 1 }} kind="soft" title="Take a photo" busy={busy === 'take'} onPress={() => add('take', async () => { const p = await takePhoto(); return p ? [p] : []; })} />
          <Button style={{ flex: 1 }} kind="soft" title="Choose photos" busy={busy === 'choose'} onPress={() => add('choose', () => choosePhotos(room))} />
        </Pair>
      ) : <P>That’s all 5. Remove one to change it.</P>}
    </Page>
  );
}

// ── 4 and 5. Documents ──
function Files({ kinds, icon, data, reload, camera }: Props & { kinds: [string, string, string][]; icon: IconName; camera?: boolean }) {
  const color = useColor();
  const [open, setOpen] = useState<string | null>(null);
  const { busy, run } = useAction();
  const add = (kind: string, how: string, pick: () => Promise<Upload | null>) => run(how, async () => {
    const file = await pick();
    if (!file) return;
    const p_file = await uploadPhoto('laundry-documents', data.laundry.id, kind, file);
    const old = await call<string | null>('add_laundry_document', { p_kind: kind, p_file, p_file_name: file.name });
    if (old) await supabase.storage.from('laundry-documents').remove([old]);
    await reload();
    setOpen(null);
  });
  const photo = async () => { const p = await takePhoto(); return p && { ...p, name: 'Photo' }; };
  return (
    <Card style={{ paddingVertical: 14, paddingHorizontal: 16 }}>
      {kinds.map(([kind, title, from], i) => {
        const file = data.documents[kind];
        const optional = !data.required_documents.includes(kind);
        return (
          <View key={kind} style={{ gap: 12 }}>
            {i > 0 && <Line />}
            <ListRow left={<Square bg={color.tile}><Icon name={icon} /></Square>} title={title} sub={file ? `${file === 'Photo' ? 'Photo added' : file}. Tap to change` : optional ? `${from}. Optional` : from}
              label={file ? `Change ${title}` : `Add ${title}`} onPress={() => setOpen(open === kind ? null : kind)}
              right={file ? <Tick bg={color.ink} tone={color.white} /> : <View style={{ backgroundColor: color.ink, borderRadius: 22, paddingHorizontal: 18, minHeight: 44, justifyContent: 'center' }}><T weight={600} tone={color.white}>Add</T></View>} />
            {open === kind && (
              <Pair>
                <Button style={{ flex: 1, backgroundColor: color.tile }} kind="soft" title="Take a photo" busy={busy === 'photo'} onPress={() => add(kind, 'photo', photo)} />
                <Button style={{ flex: 1, backgroundColor: color.tile }} kind="soft" title={camera ? 'Choose a file' : 'Upload a file'} busy={busy === 'file'} onPress={() => add(kind, 'file', chooseFile)} />
              </Pair>
            )}
          </View>
        );
      })}
    </Card>
  );
}

function need(data: LaundrySetup, kinds: [string, string, string][]) {
  const gap = kinds.find(([k]) => data.required_documents.includes(k) && !data.documents[k]);
  if (gap) throw new Error(`Add your ${gap[1].replace(/^[A-Z](?=[a-z]+ [a-z])/, (c) => c.toLowerCase())}`);
}

const BUSINESS: [string, string, string][] = [
  ['business_registration', 'Business registration', 'Certificate of registration or incorporation'],
  ['operating_permit', 'Business operating permit', 'From your district or municipal assembly'],
  ['fire_certificate', 'Fire certificate', 'From the Ghana National Fire Service'],
  ['environmental_permit', 'Environmental permit', 'From the EPA, if you have one'],
];
const Documents = (props: Props) => (
  <Page step="documents" data={props.data} save={async () => need(props.data, BUSINESS)} title="Business documents" sub="Take a clear photo of each one, or upload a PDF. Only you and Laundry Dash can see them.">
    <Files {...props} kinds={BUSINESS} icon="doc" />
  </Page>
);

const TAX: [string, string, string][] = [['tax_clearance', 'Tax clearance certificate', 'From the GRA'], ['vat_certificate', 'VAT certificate', 'If you charge VAT']];
const CARD: [string, string, string][] = [['ghana_card_front', 'Ghana Card, front', 'Take a photo'], ['ghana_card_back', 'Ghana Card, back', 'Take a photo']];
function Identity(props: Props) {
  const { data } = props;
  const [tax_number, setTax] = useState(data.private.tax_number);
  const [owner_name, setOwner] = useState(data.private.owner_name);
  const save = async () => {
    if (tax_number.trim().length < 6) throw new Error('Enter your TIN or Ghana Card number');
    if (owner_name.trim().length < 3) throw new Error('Enter the name on the Ghana Card');
    need(data, [...TAX, ...CARD]);
    await call('save_laundry_private', { p: { tax_number, owner_name } });
  };
  return (
    <Page step="identity" data={data} save={save} title="Tax and owner’s ID" sub="Only you and Laundry Dash can see these.">
      <H2>Tax</H2>
      <View style={{ gap: 10, marginTop: -8 }}>
        <Field label="Tax number (TIN or Ghana Card PIN)" placeholder="GHA-000000000-0" value={tax_number} onChangeText={setTax} autoCapitalize="characters" autoCorrect={false} />
        <Files {...props} kinds={TAX} icon="doc" />
      </View>
      <H2>Owner</H2>
      <View style={{ gap: 10, marginTop: -8 }}>
        <Field label="Name on the Ghana Card" value={owner_name} onChangeText={setOwner} autoComplete="name" />
        <Files {...props} kinds={CARD} icon="id" camera />
      </View>
    </Page>
  );
}

// ── 6. Payout ──
const NETWORKS = ['MTN', 'Telecel', 'AT'].map((n) => [n, n] as const);
function Payout({ data }: Props) {
  const p = data.private;
  const [channel, setChannel] = useState<Channel>(p.payout_channel ?? 'mobile_money');
  const [f, setF] = useState({ payout_provider: p.payout_provider, payout_number: p.payout_number, payout_name: p.payout_name });
  const set = (key: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [key]: v }));
  const mobile = channel === 'mobile_money';
  // The two ways need different details, so switching starts them empty.
  const change = (c: Channel) => {
    if (c === channel) return;
    setChannel(c);
    setF(c === p.payout_channel ? { payout_provider: p.payout_provider, payout_number: p.payout_number, payout_name: p.payout_name } : { payout_provider: '', payout_number: '', payout_name: '' });
  };
  const save = async () => {
    if (!f.payout_provider.trim()) throw new Error(mobile ? 'Choose your network' : 'Enter the name of your bank');
    const wallet = ghanaPhone(f.payout_number);
    if (mobile && !wallet) throw new Error('Enter a mobile money number, like 020 000 0198');
    if (!mobile && !/^\d{8,20}$/.test(f.payout_number.replace(/[\s-]/g, ''))) throw new Error('Enter your account number, digits only');
    if (f.payout_name.trim().length < 3) throw new Error(mobile ? 'Enter the name on the wallet' : 'Enter the name on the account');
    await call('save_laundry_private', { p: { ...f, payout_channel: channel, payout_number: mobile ? showPhone(wallet) : f.payout_number.replace(/[\s-]/g, '') } });
  };
  return (
    <Page step="payout" data={data} save={save} title="Getting paid" sub="The name must match your owner’s ID or business registration.">
      <ChannelCards value={channel} onChange={change} sub={{ mobile_money: 'To a wallet', bank_transfer: 'To an account' }} />
      <View style={{ gap: 10 }}>
        {mobile ? <Select label="Network" options={NETWORKS} value={f.payout_provider} placeholder="Choose your network" onChange={set('payout_provider')} />
          : <Field label="Bank and branch" value={f.payout_provider} onChangeText={set('payout_provider')} maxLength={60} />}
        <Field label={mobile ? 'Mobile money number' : 'Account number'} value={f.payout_number} onChangeText={set('payout_number')} keyboardType={mobile ? 'phone-pad' : 'number-pad'} />
        <Field label={mobile ? 'Name on the wallet' : 'Name on the account'} value={f.payout_name} onChangeText={set('payout_name')} />
      </View>
      <P>{`For each order you receive ${data.commission_on_transport ? 'the full amount' : 'the washing price'} minus our ${data.commission_percent}% commission${data.commission_on_transport ? '' : ', plus all of the transport fee'}.`}</P>
    </Page>
  );
}
