import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useAction } from '@/components/toast';
import { Button, Field, IdFields, Pills, Screen, Select, T } from '@/components/ui';
import { ghanaPhone, idNumber } from '@/lib/format';
import { readable, supabase } from '@/lib/supabase';
import type { IdType, Role } from '@/lib/types';
import { useColor } from '@/lib/theme';

export default function SignUp() {
  const color = useColor();
  const [form, setForm] = useState({ name: '', laundry: '', number: '', phone: '', password: '' });
  const [hostels, setHostels] = useState<{ id: string; name: string }[] | null>(null);
  const [hostel, setHostel] = useState<string | null>(null);
  const [role, setRole] = useState<Role>('student');
  const [idType, setIdType] = useState<IdType>('student_id');
  const { busy, run } = useAction();
  const laundry = role === 'laundry';
  const rider = role === 'rider';
  const set = (key: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [key]: v }));

  useEffect(() => { supabase.from('hostels').select('id, name').eq('is_active', true).order('name').then(({ data }) => setHostels(data ?? [])); }, []);

  const submit = () => run('up', async () => {
    const phone = ghanaPhone(form.phone);
    if (form.name.trim().length < 3) throw new Error('Enter your full name');
    if (laundry && form.laundry.trim().length < 2) throw new Error('Enter the name of your laundry');
    const student_number = role === 'student' ? idNumber(idType, form.number) : '';
    if (!phone) throw new Error('Enter a Ghana phone number, like 020 000 0142');
    if (role === 'student' && !hostel) throw new Error('Choose your hall');
    if (form.password.length < 8) throw new Error('Use a password of at least 8 characters');
    const full_name = form.name.trim();
    const { error } = await supabase.auth.signUp({
      phone, password: form.password,
      options: {
        data: rider ? { account_type: 'rider', full_name } : laundry ? { account_type: 'laundry', full_name, laundry_name: form.laundry.trim() }
          : { full_name, id_type: idType, student_number, hostel_id: hostel },
      },
    });
    if (error) throw new Error(/already/i.test(error.message) ? 'This phone number already has an account. Sign in instead' : readable(error.message));
  });
  return (
    <Screen back title={rider ? 'Create your rider account' : 'Create your account'} sub={rider ? 'Use the phone number your laundry has for you.' : laundry ? 'For the owner of a laundry. You add prices, photos and documents next.' : 'Use the details on your student ID. No student ID? Use your Ghana Card.'}
      footer={<Button title="Continue" busy={busy === 'up'} onPress={submit} />}>
      <Pills label="Account type" options={[['student', 'I’m a student'], ['laundry', 'I run a laundry'], ['rider', 'I’m a rider']]} value={role} onChange={setRole} />
      <View style={{ gap: 10 }}>
        <Field label={laundry ? 'Owner’s full name' : 'Full name'} value={form.name} onChangeText={set('name')} autoComplete="name" />
        {laundry ? <Field label="Laundry name" value={form.laundry} onChangeText={set('laundry')} maxLength={60} />
          : !rider && <IdFields type={idType} onType={(t) => { setIdType(t); set('number')(''); }} number={form.number} onNumber={set('number')} />}
        <Field label="Phone number" value={form.phone} onChangeText={set('phone')} keyboardType="phone-pad" autoComplete="tel" />
        {role === 'student' && <Select label="Hall" placeholder="Choose your hall" options={(hostels ?? []).map((h) => [h.id, h.name] as const)} value={hostel} onChange={setHostel} />}
        {role === 'student' && hostels?.length === 0 && <T tone={color.muted}>No halls to show. Check your internet and open this page again.</T>}
        <Field label="Password" hint="At least 8 characters" value={form.password} onChangeText={set('password')} secureTextEntry autoCapitalize="none" autoComplete="new-password" />
      </View>
    </Screen>
  );
}
