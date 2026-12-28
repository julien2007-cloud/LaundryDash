import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useAction } from '@/components/toast';
import { Button, Field, Logo, Screen, T } from '@/components/ui';
import { ghanaPhone } from '@/lib/format';
import { readable, supabase } from '@/lib/supabase';

export default function SignIn() {
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const { busy, run } = useAction();
  const submit = () => run('in', async () => {
    const number = ghanaPhone(phone);
    if (!number) throw new Error('Enter a Ghana phone number, like 020 000 0142');
    const { error } = await supabase.auth.signInWithPassword({ phone: number, password });
    if (error) throw new Error(/invalid/i.test(error.message) ? 'That phone number and password don’t match' : readable(error.message));
  });
  return (
    <Screen top={<Logo />} title="Welcome back" sub="Everyone signs in here: students, non-students, riders and laundries."
      footer={<><Button title="Sign in" busy={busy === 'in'} onPress={submit} /><Button kind="soft" title="Create an account" onPress={() => router.push('/sign-up')} /></>}>
      <View style={{ gap: 10 }}>
        <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" textContentType="username" />
        <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="current-password" onSubmitEditing={submit} />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4, marginTop: -8 }}>
        {([['Forgot your password?', '/forgot'], ['Help', '/help']] as const).map(([title, href]) => (
          <Pressable key={href} accessibilityRole="link" onPress={() => router.push(href)} style={{ minHeight: 48, justifyContent: 'center' }}><T weight={600} style={{ textDecorationLine: 'underline' }}>{title}</T></Pressable>
        ))}
      </View>
    </Screen>
  );
}
