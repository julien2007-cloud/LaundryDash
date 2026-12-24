import { router, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { PrivatePhoto } from '@/components/private-photo';
import { useAction } from '@/components/toast';
import { Button, Card, Field, Icon, Line, ListRow, Loading, P, Screen, Select, Square, T, Tick, type IconName } from '@/components/ui';
import { useProfile } from '@/lib/auth';
import { ghanaPhone, showPhone } from '@/lib/format';
import { takePhoto, uploadPhoto } from '@/lib/photo';
import { call, supabase } from '@/lib/supabase';
import type { RiderFile, RiderSetup, RiderStep, Vehicle } from '@/lib/types';
import { useRiderSetup, VEHICLES } from '@/lib/use-rider-setup';
import { useColor } from '@/lib/theme';

const ORDER: RiderStep[] = ['photo', 'card', 'travel', 'emergency'];
type Props = { data: RiderSetup; reload: () => Promise<void> };

export default function Step() {
  const { step } = useLocalSearchParams<{ step: RiderStep }>();
  const { data, error, reload } = useRiderSetup();
  if (!data) return <Loading error={error} onRetry={reload} />;
  const props = { data, reload };
  switch (step) {
    case 'photo': return <Photo {...props} />;
    case 'card': return <GhanaCard {...props} />;
    case 'travel': return <Travel {...props} />;
    default: return <Emergency {...props} />;
  }
}

const back = () => (router.canGoBack() ? router.back() : router.replace('/rider'));

/** One page of the setup. Saves, then opens the next page. The last page finishes the setup. */
function Page({ step, title, sub, data, save, children }: { step: RiderStep; title: string; sub: string; data: RiderSetup; save: () => Promise<unknown>; children: ReactNode }) {
  const color = useColor();
  const { busy, run } = useAction();
  const at = ORDER.indexOf(step);
  const next = ORDER[at + 1];
  const done = () => run('save', async () => {
    await save();
    if (data.done) return back();
    if (next) return router.replace({ pathname: '/rider/setup/[step]', params: { step: next } });
    // An earlier part may have been skipped. The list of parts shows which one.
    if ((await call<RiderSetup>('rider_setup')).missing.length) return back();
    await call('finish_rider_setup');
    router.replace('/rider/setup/ready');
  });
  return (
    <Screen back={back} top={data.done ? undefined : <T weight={600} tone={color.muted}>Step {at + 1} of 4</T>} title={title} sub={sub}
      footer={<Button title={data.done ? 'Save' : next ? 'Continue' : 'Finish'} busy={busy === 'save'} onPress={done} />}>
      {children}
    </Screen>
  );
}

/** Opens the camera and stores the photo as one of the rider's files. */
function useTake(reload: () => Promise<void>) {
  const { id } = useProfile();
  const { busy, run } = useAction();
  const take = (kind: RiderFile) => run(kind, async () => {
    const photo = await takePhoto(kind === 'photo');
    if (!photo) return;
    const bucket = kind === 'photo' ? 'rider-photos' : 'rider-documents';
    const p_file = await uploadPhoto(bucket, id, kind, photo);
    const old = await call<string | null>('add_rider_file', { p_kind: kind, p_file });
    if (old) await supabase.storage.from(bucket).remove([old]);
    await reload();
  });
  return { busy, take };
}

/** A space for one photo, which shows it once it is taken. */
function Slot({ kind, path, name, busy, take }: { kind: RiderFile; path: string | null; name: string; busy: string | null; take: (kind: RiderFile) => void }) {
  const color = useColor();
  if (path) {
    return (
      <View style={{ gap: 8 }}>
        <PrivatePhoto bucket={kind === 'photo' ? 'rider-photos' : 'rider-documents'} path={path} label={name} height={kind === 'photo' ? 340 : 196} fit={kind === 'photo' ? 'cover' : 'contain'} />
        <Button kind="soft" title="Take it again" label={`Take ${name} again`} busy={busy === kind} onPress={() => take(kind)} />
      </View>
    );
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Take a photo of ${name}`} disabled={busy === kind} onPress={() => take(kind)}
      style={({ pressed }) => ({ height: kind === 'photo' ? 340 : 196, borderRadius: 28, borderWidth: 2, borderStyle: 'dashed', borderColor: color.border, alignItems: 'center', justifyContent: 'center', gap: 12, opacity: pressed || busy === kind ? 0.6 : 1 })}>
      <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: color.orange, alignItems: 'center', justifyContent: 'center' }}><Icon name="cam" tone={color.onOrange} /></View>
      <T size={17} weight={600}>{busy === kind ? 'Saving the photo' : `Take a photo of ${name}`}</T>
    </Pressable>
  );
}

function Photo({ data, reload }: Props) {
  const { busy, take } = useTake(reload);
  const save = async () => { if (!data.photo) throw new Error('Take a photo of yourself'); };
  return (
    <Page step="photo" data={data} save={save} title="Add your photo" sub="Students see it, so they know who to give their clothes to.">
      <Slot kind="photo" path={data.photo} name="yourself" busy={busy} take={take} />
      <P>Show your whole face, in good light, without a helmet or sunglasses.</P>
    </Page>
  );
}

function GhanaCard({ data, reload }: Props) {
  const { busy, take } = useTake(reload);
  const [number, setNumber] = useState(data.ghana_card_number);
  const save = async () => {
    const digits = number.replace(/\D/g, '');
    if (!/^(GHA)?[\s-]*[\d\s-]+$/i.test(number.trim()) || digits.length !== 10) throw new Error('Enter your Ghana Card number, like GHA-000000000-0');
    if (!data.ghana_card_front) throw new Error('Take a photo of the front of your card');
    if (!data.ghana_card_back) throw new Error('Take a photo of the back of your card');
    await call('save_rider_setup', { p: { ghana_card_number: `GHA-${digits.slice(0, 9)}-${digits[9]}` } });
  };
  return (
    <Page step="card" data={data} save={save} title="Add your Ghana Card" sub="Your laundry checks it. Students can’t see it.">
      <View style={{ gap: 10 }}>
        <Field label="Ghana Card number" placeholder="GHA-000000000-0" value={number} onChangeText={setNumber} autoCapitalize="characters" autoCorrect={false} maxLength={20} />
        <Slot kind="ghana_card_front" path={data.ghana_card_front} name="the front" busy={busy} take={take} />
        <Slot kind="ghana_card_back" path={data.ghana_card_back} name="the back" busy={busy} take={take} />
      </View>
    </Page>
  );
}

const TRAVEL: [Vehicle, IconName][] = [['motorbike', 'bike'], ['car', 'car'], ['bicycle', 'cycle'], ['foot', 'walk']];

function Travel({ data, reload }: Props) {
  const color = useColor();
  const { busy, take } = useTake(reload);
  const [vehicle, setVehicle] = useState(data.vehicle);
  const [plate, setPlate] = useState(data.plate_number);
  const motor = vehicle === 'motorbike' || vehicle === 'car';
  const papers: [RiderFile & keyof RiderSetup, string, string, IconName][] = [
    ['licence', 'Driver’s licence', `For a ${vehicle}`, 'id'], ['insurance', 'Vehicle insurance', 'Photo of the sticker', 'doc'],
    ['courier_licence', 'Courier licence', data.courier_required ? 'From the courier commission' : 'If you have one', 'doc'],
  ];
  const save = async () => {
    if (!vehicle) throw new Error('Choose how you travel');
    if (motor) {
      if (plate.trim().length < 4) throw new Error('Enter your number plate');
      if (!data.licence) throw new Error('Add your driver’s licence');
      if (!data.insurance) throw new Error('Add your vehicle insurance');
      if (data.courier_required && !data.courier_licence) throw new Error('Add your courier licence');
    }
    await call('save_rider_setup', { p: { vehicle, ...(motor ? { plate_number: plate } : {}) } });
  };
  return (
    <Page step="travel" data={data} save={save} title="How do you travel?" sub="Choose what you use for pickups.">
      <View accessibilityRole="radiogroup" accessibilityLabel="How you travel" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {TRAVEL.map(([v, icon]) => {
          const on = v === vehicle;
          return (
            <Pressable key={v} accessibilityRole="radio" accessibilityLabel={VEHICLES[v]} accessibilityState={{ checked: on }} onPress={() => setVehicle(v)}
              style={{ width: '48%', flexGrow: 1, minHeight: 60, borderRadius: 20, flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? color.ink : color.soft }}>
              <Icon name={icon} size={22} tone={on ? color.white : color.ink} /><T size={17} weight={600} tone={on ? color.white : color.ink}>{VEHICLES[v]}</T>
            </Pressable>
          );
        })}
      </View>
      {motor && (
        <View style={{ gap: 10 }}>
          <Field label="Number plate" placeholder="M-26-GR 0000" value={plate} onChangeText={setPlate} autoCapitalize="characters" autoCorrect={false} maxLength={20} />
          <Card style={{ paddingVertical: 14, paddingHorizontal: 16 }}>
            {papers.map(([kind, title, sub, icon], i) => (
              <View key={kind} style={{ gap: 12 }}>
                {i > 0 && <Line />}
                <ListRow left={<Square bg={color.tile}><Icon name={icon} /></Square>} title={title} sub={busy === kind ? 'Saving the photo' : data[kind] ? 'Photo added. Tap to change' : sub}
                  label={`${data[kind] ? 'Change' : 'Add'} ${title}`} onPress={() => take(kind)}
                  right={data[kind] ? <Tick bg={color.ink} tone={color.white} /> : <View style={{ backgroundColor: color.ink, borderRadius: 22, paddingHorizontal: 18, minHeight: 44, justifyContent: 'center' }}><T weight={600} tone={color.white}>Add</T></View>} />
              </View>
            ))}
          </Card>
        </View>
      )}
      {vehicle && !motor && <P>Nothing else to add here.</P>}
    </Page>
  );
}

const RELATIONS = ['Mother', 'Father', 'Sister', 'Brother', 'Husband or wife', 'Friend', 'Other'].map((r) => [r, r] as const);

function Emergency({ data }: Props) {
  const { phone: own } = useProfile();
  const [f, setF] = useState({ emergency_name: data.emergency_name, emergency_phone: data.emergency_phone && showPhone(data.emergency_phone), emergency_relation: data.emergency_relation });
  const set = (key: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [key]: v }));
  const save = async () => {
    const phone = ghanaPhone(f.emergency_phone);
    if (f.emergency_name.trim().length < 3) throw new Error('Enter their full name');
    if (!phone) throw new Error('Enter a Ghana phone number, like 020 000 0119');
    if (phone === ghanaPhone(own)) throw new Error('Enter someone else’s number, not your own');
    if (!f.emergency_relation) throw new Error('Choose how you know them');
    await call('save_rider_setup', { p: { ...f, emergency_phone: showPhone(phone) } });
  };
  return (
    <Page step="emergency" data={data} save={save} title="Emergency contact" sub="Someone we can call if anything happens to you on a trip.">
      <View style={{ gap: 10 }}>
        <Field label="Full name" value={f.emergency_name} onChangeText={set('emergency_name')} maxLength={100} />
        <Field label="Phone number" value={f.emergency_phone} onChangeText={set('emergency_phone')} keyboardType="phone-pad" />
        <Select label="Relationship" options={RELATIONS} value={f.emergency_relation || null} placeholder="Choose" onChange={set('emergency_relation')} />
      </View>
    </Page>
  );
}
