import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useAction } from '@/components/toast';
import { Button, Icon, IdFields, Notice, RoundButton, Screen, T } from '@/components/ui';
import { useAuth, useProfile } from '@/lib/auth';
import { idName, idNumber } from '@/lib/format';
import { takePhoto, uploadPhoto, type Photo } from '@/lib/photo';
import { call } from '@/lib/supabase';
import { useColor } from '@/lib/theme';
import type { IdType } from '@/lib/types';

type Side = 'front' | 'back';

export default function IdPhotos() {
  const color = useColor();
  const profile = useProfile();
  const { refresh, signOut } = useAuth();
  const sent = profile.verification;
  const [type, setType] = useState<IdType>(profile.is_student ? (sent?.id_type ?? 'student_id') : 'ghana_card');
  // Each card keeps its own number and photos, so changing your mind loses nothing.
  const [numbers, setNumbers] = useState<Partial<Record<IdType, string>>>({ [type]: sent?.student_number ?? '' });
  const [taken, setTaken] = useState<Partial<Record<`${IdType} ${Side}`, Photo>>>({});
  const photos = { front: taken[`${type} front`], back: taken[`${type} back`] };
  const { busy, run } = useAction();

  const take = (side: Side) => run(side, async () => {
    const photo = await takePhoto();
    if (photo) setTaken((p) => ({ ...p, [`${type} ${side}`]: photo }));
  });
  const send = () => run('send', async () => {
    if (!photos.front || !photos.back) return;
    const p_number = idNumber(type, numbers[type] ?? '');
    const [p_front, p_back] = await Promise.all([
      uploadPhoto('student-ids', profile.id, 'front', photos.front),
      uploadPhoto('student-ids', profile.id, 'back', photos.back),
    ]);
    await call('submit_student_id', { p_front, p_back, p_type: type, p_number });
    await refresh();
    router.replace('/student');
  });

  return (
    <Screen back={() => run('out', signOut)} top={<RoundButton icon="user" label="Account" onPress={() => router.push('/account')} />}
      title={`Add your ${idName(type)}`} sub={type === 'ghana_card' ? 'We use it to confirm who you are.' : 'We use it to confirm you’re a student here. No student ID? Use your Ghana Card.'}
      footer={<Button title="Send my ID" disabled={!photos.front || !photos.back} busy={busy === 'send'} onPress={send} />}>
      {sent?.status === 'rejected' && <Notice><T weight={600}>We couldn’t approve your last photos</T><T>{sent.note ?? 'Please take clearer ones.'}</T></Notice>}
      <View style={{ gap: 12 }}>
        <IdFields cardOnly={!profile.is_student} type={type} onType={setType} number={numbers[type] ?? ''} onNumber={(n) => setNumbers((x) => ({ ...x, [type]: n }))} />
        {(['front', 'back'] as const).map((side) => {
          const photo = photos[side];
          return (
            <Pressable key={side} accessibilityRole="button" accessibilityLabel={photo ? `Retake the ${side}` : `Take a photo of the ${side}`} onPress={() => take(side)}
              style={{ height: 196, borderRadius: 28, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', gap: 14, borderWidth: photo ? 0 : 2, borderStyle: 'dashed', borderColor: color.border }}>
              {photo ? (
                <>
                  <Image source={photo.uri} contentFit="cover" style={{ position: 'absolute', inset: 0 }} />
                  <View style={{ position: 'absolute', left: 12, bottom: 12, borderRadius: 18, backgroundColor: color.tile, paddingHorizontal: 14, paddingVertical: 6 }}>
                    <T weight={600}>{side === 'front' ? 'Front' : 'Back'} added. Tap to retake</T>
                  </View>
                </>
              ) : (
                <>
                  <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: color.orange, alignItems: 'center', justifyContent: 'center' }}><Icon name="cam" size={30} tone={color.onOrange} /></View>
                  <T size={17} weight={600}>Take a photo of the {side}</T>
                </>
              )}
            </Pressable>
          );
        })}
      </View>
    </Screen>
  );
}
