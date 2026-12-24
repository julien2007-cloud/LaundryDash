import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useAction } from '@/components/toast';
import { Button, Field, P, Screen } from '@/components/ui';
import { ghanaPhone } from '@/lib/format';
import { call } from '@/lib/supabase';

export default function AddRider() {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const { busy, run } = useAction();
  const add = () => run('add', async () => {
    const number = ghanaPhone(phone);
    if (name.trim().length < 3) throw new Error('Enter the rider’s full name');
    if (!number) throw new Error('Enter a Ghana phone number, like 020 000 0176');
    await call('add_rider', { p_name: name, p_phone: number });
    router.replace({ pathname: '/laundry/riders/invite/[phone]', params: { phone: number.slice(1) } });
  });
  return (
    <Screen back title="Add a rider" sub="They will only get orders from your laundry." footer={<Button title="Get invite code" busy={busy === 'add'} onPress={add} />}>
      <View style={{ gap: 10 }}>
        <Field label="Full name" value={name} onChangeText={setName} maxLength={100} />
        <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
      </View>
      <P>They sign up with this number and the code you give them. Then they add their photo, Ghana Card and how they travel.</P>
    </Screen>
  );
}
