import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { CodeStep, sixDigits } from '@/components/code-step';
import { useAction, useToast } from '@/components/toast';
import { Button, Field, P, RoundButton, Screen } from '@/components/ui';
import { useAuth, useProfile } from '@/lib/auth';
import { ask, call } from '@/lib/supabase';

const WRONG = {
  wrong: 'That code is not right. Check the email and try again', expired: 'That code is too old. Ask for a new one',
  too_many: 'That is too many tries. Ask for a new code', taken: 'Another account already uses this student email',
};

/** A student shows that they study here: a code goes to their university email. */
export default function StudentEmail() {
  const profile = useProfile();
  const { settings, refresh, signOut } = useAuth();
  const { busy, run } = useAction();
  const toast = useToast();
  const domains = settings?.student_email_domains ?? [];
  const endings = domains.map((d) => `@${d}`).join(' or ');
  const [email, setEmail] = useState(profile.verification?.email ?? '');
  const [sent, setSent] = useState<{ to: string; at: number } | null>(null);
  const setup = profile.verification?.status === 'incomplete' || profile.verification?.status === 'rejected';
  if (!profile.is_student || profile.verification?.email_verified_at) return <Redirect href="/student" />;

  const send = () => run('send', async () => {
    const to = email.trim().toLowerCase();
    if (!domains.some((d) => to.endsWith(`@${d}`))) throw new Error(`Use your student email, which ends in ${endings}`);
    await ask('student-mail', { email: to });
    setSent({ to, at: Date.now() });
  });
  const confirm = (code: string) => run('confirm', async () => {
    const result = await call<'ok' | keyof typeof WRONG>('confirm_student_mail', { p_code: sixDigits(code) });
    if (result !== 'ok') throw new Error(WRONG[result]);
    toast('Student email confirmed');
    await refresh();
    router.replace('/student');
  });
  const account = <RoundButton icon="user" label="Account" onPress={() => router.push('/account')} />;

  if (sent) {
    return (
      <CodeStep title="Check your student email" sub={`We sent a 6-digit code to ${sent.to}. It works for 15 minutes.`} action="Confirm" busy={busy} sentAt={sent.at} onResend={send} onConfirm={confirm} onBack={() => setSent(null)}>
        <P>Can’t find it? Look in Junk or Spam too. It comes from Laundry Express.</P>
      </CodeStep>
    );
  }
  return (
    <Screen back={setup ? () => run('out', signOut) : true} top={setup ? account : undefined} title="Confirm your student email" sub="We send a code to your university email. It opens in Outlook for the University of Ghana, and in Gmail for UPSA and GIMPA."
      footer={<Button title="Send the code" disabled={!email.trim()} busy={busy === 'send'} onPress={send} />}>
      <Field label="Student email" placeholder={`you@${domains[0] ?? ''}`} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" maxLength={100} />
      <P>{`It ends in ${endings}. Not a student? Create a new account and choose “I’m not a student”.`}</P>
    </Screen>
  );
}
