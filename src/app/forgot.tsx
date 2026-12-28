import { router } from 'expo-router';
import { useState } from 'react';
import { CodeStep, sixDigits } from '@/components/code-step';
import { useAction, useToast } from '@/components/toast';
import { Button, Chevron, Field, Icon, ListRow, P, Screen, Square } from '@/components/ui';
import { ghanaPhone } from '@/lib/format';
import { ask, readable, supabase } from '@/lib/supabase';

/** A new password, with a code from the email on the account or from us. */
export default function Forgot() {
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  /** `sentAt` is missing for someone who got their code from us. */
  const [step, setStep] = useState<{ number: string; sentAt?: number } | null>(null);
  const { busy, run } = useAction();
  const toast = useToast();
  const number = () => {
    const n = ghanaPhone(phone);
    if (!n) throw new Error('Enter a Ghana phone number, like 020 000 0142');
    return n;
  };
  const send = () => run('send', async () => {
    const n = number();
    await ask('account', { action: 'forgot', phone: n });
    setStep({ number: n, sentAt: Date.now() });
  });
  const save = (code: string) => run('confirm', async () => {
    sixDigits(code);
    if (password.length < 8) throw new Error('Use a password of at least 8 characters');
    await ask('account', { action: 'password', phone: step!.number, code, password });
    toast('Your new password is saved');
    const { error } = await supabase.auth.signInWithPassword({ phone: step!.number, password });
    if (error) { router.replace('/sign-in'); throw new Error(readable(error.message)); }
  });
  const help = <ListRow left={<Square><Icon name="help" /></Square>} title="No email on your account?" sub="Contact us and we give you a code" right={<Chevron />} onPress={() => router.push('/help')} />;

  if (step) {
    return (
      <CodeStep title="Choose a new password" action="Save and sign in" busy={busy} sentAt={step.sentAt} onResend={step.sentAt ? send : undefined} onConfirm={save} onBack={() => setStep(null)}
        sub={step.sentAt ? 'If this account has a confirmed email, a 6-digit code is on its way there. It works for 15 minutes.' : 'Type the 6-digit code we gave you. It works for 1 hour.'}>
        <Field label="New password" hint="At least 8 characters" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="new-password" />
        {step.sentAt && <><P>Can’t find the email? Look in your junk folder too.</P>{help}</>}
      </CodeStep>
    );
  }
  return (
    <Screen back title="Forgot your password?" sub="We send a code to the email on your account. With it you choose a new password."
      footer={<><Button title="Send the code" disabled={!phone.trim()} busy={busy === 'send'} onPress={send} /><Button kind="soft" title="I already have a code" disabled={!phone.trim()} onPress={() => run('have', async () => setStep({ number: number() }))} /></>}>
      <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" onSubmitEditing={send} />
      {help}
    </Screen>
  );
}
