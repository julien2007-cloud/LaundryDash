// A recovery email, and a new password for someone who forgot theirs.
//   { action: 'email', email }                   signed in: sends a code to that address
//   { action: 'forgot', phone }                  signed out: sends a code to the email on the account, if there is one
//   { action: 'password', phone, code, password } signed out: sets the new password. The code came by email, or from a founder.
import { needMail, sendCode } from '../_shared/mail.ts';
import { answer, call, db, Problem, reply, userOf } from '../_shared/server.ts';

type Made = { user: string; email: string; code: string };
const WRONG: Record<string, string> = { wrong: 'That code is not right, or it is too old', too_many: 'That is too many tries. Ask for a new code' };

async function recoveryEmail(req: Request, email: string) {
  const user = await userOf(req);
  needMail();
  const made = await call<Made>('start_recovery_email', { p_user: user, p_email: email });
  try {
    await sendCode(made.email, made.code, 'to confirm your email');
  } catch (e) {
    console.error('The email was not sent:', e);
    await call('undo_account_code', { p_user: user, p_kind: 'email', p_used: false });
    throw new Problem('We could not send the email. Check the address and try again');
  }
  return reply({ email: made.email });
}

async function forgot(phone: string) {
  needMail();
  const made = await call<Made | null>('start_password_reset', { p_phone: phone });
  // The answer is the same with and without an account, and it does not wait for the email, which would give it away.
  if (made) {
    const sending = sendCode(made.email, made.code, 'to choose a new password').catch(async (e) => {
      console.error('The email was not sent:', e);
      await call('undo_account_code', { p_user: made.user, p_kind: 'password', p_used: false });
    });
    // Supabase keeps the function awake until the email is out.
    (globalThis as { EdgeRuntime?: { waitUntil(work: Promise<unknown>): void } }).EdgeRuntime?.waitUntil(sending);
  }
  return reply({ ok: true });
}

async function newPassword(phone: string, code: string, password: string) {
  if (password.length < 8) throw new Problem('Use a password of at least 8 characters');
  if (password.length > 72) throw new Problem('Use a password of at most 72 characters');
  const used = await call<{ result: string; user: string | null }>('use_password_code', { p_phone: phone, p_code: code });
  if (used.result !== 'ok' || !used.user) throw new Problem(WRONG[used.result] ?? WRONG.wrong);
  // Supabase also signs the account out on every other phone.
  const { error } = await db.auth.admin.updateUserById(used.user, { password });
  if (error) {
    await call('undo_account_code', { p_user: used.user, p_kind: 'password', p_used: true });
    if (error.code === 'weak_password') throw new Problem('That password is too easy to guess. Choose another one');
    throw error;
  }
  return reply({ ok: true });
}

Deno.serve((req) => answer(async () => {
  if (req.method === 'OPTIONS') return reply({});
  if (req.method !== 'POST') return reply({ error: 'Not found' }, 404);
  const b = await req.json().catch(() => ({}));
  const text = (v: unknown) => String(v ?? '');
  if (b.action === 'email') return recoveryEmail(req, text(b.email));
  if (b.action === 'forgot') return forgot(text(b.phone));
  if (b.action === 'password') return newPassword(text(b.phone), text(b.code), text(b.password));
  return reply({ error: 'Not found' }, 404);
}));
