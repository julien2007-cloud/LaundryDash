import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useAction, useToast } from '@/components/toast';
import { Button, Field, Screen } from '@/components/ui';
import { useProfile } from '@/lib/auth';
import { readable, supabase } from '@/lib/supabase';

export default function Password() {
  const profile = useProfile();
  const { busy, run } = useAction();
  const toast = useToast();
  const [old, setOld] = useState('');
  const [password, setPassword] = useState('');
  const save = () => run('save', async () => {
    if (password.length < 8) throw new Error('Use a new password of at least 8 characters');
    if (password === old) throw new Error('Choose a password you are not using now');
    // Someone holding an unlocked phone must not be able to take over the account.
    const phone = `+${profile.phone.replace(/\D/g, '')}`;
    const check = await supabase.auth.signInWithPassword({ phone, password: old });
    if (check.error) throw new Error(/invalid/i.test(check.error.message) ? 'Your current password is not right' : readable(check.error.message));
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw new Error(readable(error.message));
    toast('Your new password is saved');
    router.back();
  });
  return (
    <Screen back title="Change your password" footer={<Button title="Save" disabled={!old || !password} busy={busy === 'save'} onPress={save} />}>
      <View style={{ gap: 10 }}>
        <Field label="Current password" value={old} onChangeText={setOld} secureTextEntry autoCapitalize="none" autoComplete="current-password" />
        <Field label="New password" hint="At least 8 characters" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="new-password" onSubmitEditing={save} />
      </View>
    </Screen>
  );
}
