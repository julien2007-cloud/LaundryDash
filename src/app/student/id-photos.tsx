import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useAction } from '@/components/toast';
import { Button, Icon, Notice, RoundButton, Screen, T } from '@/components/ui';
import { useAuth, useProfile } from '@/lib/auth';
import { takePhoto, uploadPhoto, type Photo } from '@/lib/photo';
import { call } from '@/lib/supabase';
import { useColor } from '@/lib/theme';

export default function IdPhotos() {
  const color = useColor();
  const profile = useProfile();
  const { refresh, signOut } = useAuth();
  const [photos, setPhotos] = useState<{ front?: Photo; back?: Photo }>({});
  const { busy, run } = useAction();

  const take = (side: 'front' | 'back') => run(side, async () => {
    const photo = await takePhoto();
    if (photo) setPhotos((p) => ({ ...p, [side]: photo }));
  });
  const send = () => run('send', async () => {
    if (!photos.front || !photos.back) return;
    const [p_front, p_back] = await Promise.all([
      uploadPhoto('student-ids', profile.id, 'front', photos.front),
      uploadPhoto('student-ids', profile.id, 'back', photos.back),
    ]);
    await call('submit_student_id', { p_front, p_back });
    await refresh();
    router.replace('/student');
  });

  return (
    <Screen back={() => run('out', signOut)} top={<RoundButton icon="user" label="Account" onPress={() => router.push('/account')} />}
      title="Add your student ID" sub="We use it to confirm you’re a student here."
      footer={<Button title="Send my ID" disabled={!photos.front || !photos.back} busy={busy === 'send'} onPress={send} />}>
      {profile.verification?.status === 'rejected' && <Notice><T weight={600}>We couldn’t approve your last photos</T><T>{profile.verification.note ?? 'Please take clearer ones.'}</T></Notice>}
      <View style={{ gap: 12 }}>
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
