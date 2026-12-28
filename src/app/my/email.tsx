import { router } from 'expo-router';
import { useState } from 'react';
import { CodeStep, sixDigits } from '@/components/code-step';
import { useAction, useToast } from '@/components/toast';
import { Button, Field, P, Screen } from '@/components/ui';
import { useAuth, useProfile } from '@/lib/auth';
import { ask, call } from '@/lib/supabase';

const WRONG = { wrong: 'That code is not right. Check the email and try again', expired: 'That code is too old. Ask for a new one', too_many: 'That is too many tries. Ask for a new code' };

/** The address a forgotten password goes through. */
export default function RecoveryEmail() {
  const profile = useProfile();
  const { refresh } = useAuth();
  const { busy, run } = useAction();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState<{ to: string; at: number } | null>(null);
  const send = () => run('send', async () => {
    const r = await ask<{ email: string }>('account', { action: 'email', email: email.trim() });
    setSent({ to: r.email, at: Date.now() });
  });
  const confirm = (code: string) => run('confirm', async () => {
    const result = await call<'ok' | keyof typeof WRONG>('confirm_recovery_email', { p_code: sixDigits(code) });
    if (result !== 'ok') throw new Error(WRONG[result]);
    await refresh();
    toast('Your email is saved');
    router.back();
  });
  if (sent) {
    return (
      <CodeStep title="Check your email" sub={`We sent a 6-digit code to ${sent.to}. It works for 15 minutes.`} action="Confirm" busy={busy} sentAt={sent.at} onResend={send} onConfirm={confirm} onBack={() => setSent(null)}>
        <P>Can’t find it? Look in your junk folder too. It comes from Laundry Express.</P>
      </CodeStep>
    );
  }
  return (
    <Screen back title="Email for your password" sub="If you forget your password, we send a code to this address." footer={<Button title="Send the code" disabled={!email.trim()} busy={busy === 'send'} onPress={send} />}>
      {profile.recovery_email && <P>{`Now ${profile.recovery_email}. Type a new address to change it.`}</P>}
      <Field label="Email" placeholder="you@example.com" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" maxLength={100} onSubmitEditing={send} />
    </Screen>
  );
}
