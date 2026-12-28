// Emails a student a 6-digit code, to prove the university address is theirs.
import { needMail, sendCode } from '../_shared/mail.ts';
import { answer, call, Problem, reply, userOf } from '../_shared/server.ts';

Deno.serve((req) => answer(async () => {
  if (req.method === 'OPTIONS') return reply({});
  if (req.method !== 'POST') return reply({ error: 'Not found' }, 404);
  const user = await userOf(req);
  needMail();
  const { email } = await req.json().catch(() => ({}));
  const made = await call<{ email: string; code: string }>('start_student_mail', { p_user: user, p_email: String(email ?? '') });
  try {
    await sendCode(made.email, made.code, 'to confirm your student email');
  } catch (e) {
    console.error('The email was not sent:', e);
    await call('undo_student_mail', { p_user: user });
    throw new Problem('We could not send the email. Check the address and try again');
  }
  return reply({ email: made.email });
}));
