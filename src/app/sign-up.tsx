import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { HallPicker } from '@/components/hall-picker';
import { useAction } from '@/components/toast';
import { Button, Field, IdFields, Pills, Screen, T } from '@/components/ui';
import { ghanaPhone, idNumber } from '@/lib/format';
import { readable, supabase } from '@/lib/supabase';
import type { IdType, Role } from '@/lib/types';
import { useColor } from '@/lib/theme';

export default function SignUp() {
  const color = useColor();
  const [form, setForm] = useState({ name: '', laundry: '', number: '', phone: '', password: '' });
  const [hostel, setHostel] = useState<string | null>(null);
  const [role, setRole] = useState<Role | 'non_student'>('student');
  const [idType, setIdType] = useState<IdType>('student_id');
  const { busy, run } = useAction();
  const laundry = role === 'laundry';
  const rider = role === 'rider';
  const student = role === 'student';
  const guest = role === 'non_student';
  const card = guest ? 'ghana_card' : idType;
  const set = (key: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [key]: v }));

  const submit = () => run('up', async () => {
    const phone = ghanaPhone(form.phone);
    if (form.name.trim().length < 3) throw new Error('Enter your full name');
    if (laundry && form.laundry.trim().length < 2) throw new Error('Enter the name of your laundry');
    const student_number = student || guest ? idNumber(card, form.number) : '';
    if (!phone) throw new Error('Enter a Ghana phone number, like 020 000 0142');
    if (student && !hostel) throw new Error('Choose your campus and your hall or hostel');
    if (form.password.length < 8) throw new Error('Use a password of at least 8 characters');
    const full_name = form.name.trim();
    const { error } = await supabase.auth.signUp({
      phone, password: form.password,
      options: {
        data: {
          full_name, terms: 'yes', // they agree by tapping Continue, under the line that says so
          ...(rider ? { account_type: 'rider' } : laundry ? { account_type: 'laundry', laundry_name: form.laundry.trim() }
            : guest ? { account_type: 'non_student', id_type: card, student_number } : { id_type: card, student_number, hostel_id: hostel }),
        },
      },
    });
    if (error) throw new Error(/already/i.test(error.message) ? 'This phone number already has an account. Sign in instead' : readable(error.message));
  });
  const link = (title: string, href: '/terms' | '/privacy') => <T size={14} weight={600} accessibilityRole="link" onPress={() => router.push(href)} style={{ textDecorationLine: 'underline' }}>{title}</T>;
  return (
    <Screen back title={rider ? 'Create your rider account' : 'Create your account'} sub={rider ? 'Use the phone number your laundry has for you.' : laundry ? 'For the owner of a laundry. You add prices, photos and documents next.' : guest ? 'Anyone can use Laundry Express. Use the details on your Ghana Card. You choose where we collect from next.' : 'Use the details on your student ID. No student ID? Use your Ghana Card.'}
      footer={<><T size={14} center tone={color.muted}>By tapping Continue you agree to our {link('Terms', '/terms')} and {link('Privacy', '/privacy')} pages.</T><Button title="Continue" busy={busy === 'up'} onPress={submit} /></>}>
      <Pills<Role | 'non_student'> label="Account type" options={[['student', 'I’m a student'], ['non_student', 'I’m not a student'], ['laundry', 'I run a laundry'], ['rider', 'I’m a rider']]} value={role} onChange={(r) => { if (r === 'non_student' || role === 'non_student') set('number')(''); setRole(r); }} />
      <View style={{ gap: 10 }}>
        <Field label={laundry ? 'Owner’s full name' : 'Full name'} value={form.name} onChangeText={set('name')} autoComplete="name" />
        {laundry ? <Field label="Laundry name" value={form.laundry} onChangeText={set('laundry')} maxLength={60} />
          : !rider && <IdFields cardOnly={guest} type={card} onType={(t) => { setIdType(t); set('number')(''); }} number={form.number} onNumber={set('number')} />}
        <Field label="Phone number" value={form.phone} onChangeText={set('phone')} keyboardType="phone-pad" autoComplete="tel" />
        {student && <HallPicker value={hostel} onChange={setHostel} />}
        <Field label="Password" hint="At least 8 characters" value={form.password} onChangeText={set('password')} secureTextEntry autoCapitalize="none" autoComplete="new-password" />
      </View>
    </Screen>
  );
}
