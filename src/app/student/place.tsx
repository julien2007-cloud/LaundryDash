import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { CampusMap } from '@/components/campus-map';
import { HallPicker } from '@/components/hall-picker';
import { useAction } from '@/components/toast';
import { Button, Field, H2, P, Pills, Screen } from '@/components/ui';
import { useAuth, useProfile } from '@/lib/auth';
import { currentPlace } from '@/lib/here';
import { call } from '@/lib/supabase';
import type { Point } from '@/lib/types';

/** Where riders collect and return the clothes. A hall for students, a hall or an own address for everyone else. */
export default function PickupPlace() {
  const profile = useProfile();
  const { refresh, signOut } = useAuth();
  const { busy, run } = useAction();
  const now = profile.hostel;
  const [own, setOwn] = useState(!profile.is_student && (now?.is_private ?? true));
  const [hall, setHall] = useState(now && !now.is_private ? now.id : null);
  const [address, setAddress] = useState(now?.is_private ? now.name : '');
  const [at, setAt] = useState<Point | null>(now?.is_private ? { lat: now.lat, lng: now.lng } : null);
  const first = !now;

  const locate = () => run('here', async () => setAt(await currentPlace()));
  const save = () => run('save', async () => {
    if (!own && !hall) throw new Error('Choose a campus and a hall or hostel');
    if (own && address.trim().length < 5) throw new Error('Write your address, like 12 Palm Street, East Legon');
    if (own && !at) throw new Error('Set your place on the map');
    await call('save_my_place', own ? { p_address: address, p_lat: at!.lat, p_lng: at!.lng } : { p_hall: hall });
    await refresh();
    if (first) router.replace('/student');
    else router.back();
  });
  return (
    <Screen back={first ? () => run('out', signOut) : true} title={profile.is_student ? 'Your hall' : 'Where do we collect from?'} sub="Riders collect your clothes here and bring them back."
      footer={<Button title={first ? 'Continue' : 'Save'} busy={busy === 'save'} onPress={save} />}>
      {!profile.is_student && <Pills label="Pickup place" options={[[true, 'My address'], [false, 'A hall on campus']]} value={own} onChange={setOwn} />}
      {own ? (
        <>
          <Field label="Address" placeholder="12 Palm Street, East Legon" hint="Add a landmark if your place is hard to find" value={address} onChangeText={setAddress} maxLength={120} />
          <H2>Place on the map</H2>
          {at && <View style={{ height: 170, borderRadius: 24, overflow: 'hidden', marginTop: -8 }}><CampusMap key={`${at.lat},${at.lng}`} markers={[{ id: 'home', kind: 'home', label: 'You', ...at }]} /></View>}
          <View style={{ gap: 8, marginTop: -8 }}>
            <P>{at ? 'Riders are sent here. Do this again if the pin is wrong.' : 'Stand at your address and tap the button. Riders are sent there.'}</P>
            <Button kind="soft" title={at ? 'Set it again' : 'I’m at my address now'} busy={busy === 'here'} onPress={locate} />
          </View>
          <P>Only your rider, your laundry and the Laundry Express team can see your address.</P>
        </>
      ) : (
        <HallPicker value={hall} onChange={setHall} />
      )}
    </Screen>
  );
}
