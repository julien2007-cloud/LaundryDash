import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useAction, useToast } from '@/components/toast';
import { Between, Button, Card, Field, H2, Icon, Pills, Screen, Square, T } from '@/components/ui';
import { useProfile } from '@/lib/auth';
import { choosePhotos, takePhoto, uploadPhoto, type Photo } from '@/lib/photo';
import { KIND, kindsFor } from '@/lib/problems';
import { call } from '@/lib/supabase';
import { useColor } from '@/lib/theme';
import type { ProblemKind } from '@/lib/types';

/** Tells the founders about a problem: with an order, with the messages on a trip, or anything else. */
export default function Report() {
  const color = useColor();
  const { order, trip } = useLocalSearchParams<{ order?: string; trip?: string }>();
  const profile = useProfile();
  const { busy, run } = useAction();
  const toast = useToast();
  const [kind, setKind] = useState<ProblemKind | null>(trip ? 'chat' : null);
  const [message, setMessage] = useState('');
  const [photo, setPhoto] = useState<Photo | null>(null);
  const pick = (name: string, from: () => Promise<Photo | null | undefined>) => run(name, async () => { const p = await from(); if (p) setPhoto(p); });
  const send = () => run('send', async () => {
    if (!kind) throw new Error('Choose what it is about');
    if (!message.trim()) throw new Error('Write what happened');
    const p_photo = photo ? await uploadPhoto('problem-photos', profile.id, 'problem', photo) : null;
    await call('report_problem', { p_kind: kind, p_message: message.trim(), p_order: order ?? null, p_trip: trip ?? null, p_photo });
    toast('Sent. We answer you in Alerts and in Help');
    if (router.canGoBack()) router.back(); else router.replace('/help');
  });
  const small = { flex: 1, minHeight: 48, borderRadius: 24, paddingHorizontal: 8, backgroundColor: color.tile };
  return (
    <Screen back title={trip ? 'Report these messages' : 'Report a problem'} sub={trip ? 'We read the messages of this trip to look into it. The other person is not told.' : 'Only Laundry Express sees this.'}
      footer={<Button title="Send" busy={busy === 'send'} onPress={send} />}>
      {!trip && <><H2>What is it about?</H2><Pills<ProblemKind> label="What is it about?" options={kindsFor(profile.role, Boolean(order)).map((k) => [k, KIND[k]] as const)} value={kind} onChange={setKind} /></>}
      <Field label="What happened?" value={message} onChangeText={setMessage} multiline maxLength={1000} />
      <Card style={{ padding: 16 }}>
        <Between>
          {photo ? <Image source={photo.uri} contentFit="cover" style={{ width: 56, height: 56, borderRadius: 14 }} /> : <Square size={56} bg={color.tile}><Icon name="cam" /></Square>}
          <View style={{ flex: 1 }}><T size={17} weight={600}>Add a photo</T><T size={15} tone={color.muted}>Only if it helps</T></View>
        </Between>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button kind="soft" title="Take a photo" busy={busy === 'take'} onPress={() => pick('take', takePhoto)} style={small} />
          <Button kind="soft" title={photo ? 'Remove' : 'Choose one'} busy={busy === 'choose'} onPress={() => (photo ? setPhoto(null) : pick('choose', async () => (await choosePhotos(1))[0]))} style={small} />
        </View>
      </Card>
    </Screen>
  );
}
