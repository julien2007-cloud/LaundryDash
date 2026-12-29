// Starts a Paystack payment, and records it only after Paystack itself says the money arrived.
// Secret it needs: PAYSTACK_SECRET_KEY. sk_test_… takes no real money, sk_live_… does. See README.md.
//   POST from the app      { action: 'start' | 'check', order }
//   POST from the admin    { action: 'split-…', laundry }, see split.ts
//   POST from Paystack     a signed message when someone has paid (the webhook)
//   GET  ?back=…           where Paystack sends the browser afterwards. It opens the app again.
//   GET  ?mode             says if real money is on, for the admin website. Never says the key.
import { answer, call, Problem, reply, userOf } from '../_shared/server.ts';
import { key, mode, paystack, Refused } from './api.ts';
import { split } from './split.ts';

type Paid = { status: string; reference: string; amount: number; requested_amount?: number | null; currency: string; channel: string; fees_split?: { subaccount?: number | string } | null };
type Open = { paid: boolean; references: { reference: string; seconds: number }[] } | null;

/** Asks Paystack what happened to one payment and records it. */
async function settle(reference: string): Promise<'paid' | 'processing' | 'open'> {
  const t = await paystack<Paid>(`/transaction/verify/${encodeURIComponent(reference)}`);
  if (!t) return 'open';
  if (t.status === 'success') {
    // If Paystack is set to let customers pay its fee, `amount` is our price plus that fee and `requested_amount` is our price.
    // Someone who paid less than our price never counts as paid.
    const price = t.requested_amount && t.amount > t.requested_amount ? t.requested_amount : t.amount;
    // What the laundry gets. Paystack normally confirms the amount we asked for. If it says another one, that one counts.
    const share = Number(t.fees_split?.subaccount);
    if (Number.isInteger(share) && share > 0 && share < t.amount) await call('payment_split', { p_reference: reference, p_amount: share });
    const result = await call<string>('mark_paid', { p_reference: reference, p_amount: price, p_currency: t.currency, p_channel: t.channel });
    if (result === 'paid' || result === 'duplicate') return 'paid';
    throw new Error(`Payment ${reference} is ${result}: Paystack says ${t.amount} ${t.currency}`);
  }
  if (t.status === 'failed' || t.status === 'reversed') await call('payment_failed', { p_reference: reference });
  return ['ongoing', 'pending', 'processing', 'queued'].includes(t.status) ? 'processing' : 'open';
}

/** Looks at every payment of this order that is not answered yet. */
async function look(user: string, order: string) {
  const open = await call<Open>('open_payments', { p_user: user, p_order: order });
  if (!open) throw new Problem('Order not found');
  if (open.paid) return 'paid';
  const now = await Promise.all(open.references.map(async (x) => ({ ...x, is: await settle(x.reference) })));
  if (now.some((x) => x.is === 'paid')) return 'paid';
  // After ten minutes a payment that hangs no longer stops a new try.
  return now.some((x) => x.is === 'processing' && x.seconds < 600) ? 'processing' : 'open';
}

/** Only our own app, or a phone or computer that is testing it. Never another website. */
const isOurs = (link: string) => /^(laundryexpress|exp|exps):\/\//.test(link)
  || /^http:\/\/(localhost|127\.0\.0\.1|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2})(:\d+)?(\/|$)/.test(link);

const isUuid = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x);

async function fromPaystack(req: Request, signature: string) {
  if (!key) return reply({ error: 'Payments are not set up yet' }, 401);
  const raw = new Uint8Array(await req.arrayBuffer());
  const hmac = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-512' }, false, ['verify']);
  const given = new Uint8Array((signature.match(/../g) ?? []).map((x) => parseInt(x, 16)));
  if (!(await crypto.subtle.verify('HMAC', hmac, given, raw))) return reply({ error: 'Wrong signature' }, 401);
  const event = JSON.parse(new TextDecoder().decode(raw));
  // An error here makes Paystack send the message again later.
  if (event.event === 'charge.success' && typeof event.data?.reference === 'string') await settle(event.data.reference);
  return reply({ ok: true });
}

Deno.serve((req) => answer(async () => {
  if (req.method === 'OPTIONS') return reply({});
  if (req.method === 'GET') {
    const asked = new URL(req.url).searchParams;
    if (asked.has('mode')) return reply({ mode });
    const back = asked.get('back') ?? '';
    if (isOurs(back)) return new Response(null, { status: 302, headers: { Location: back } });
    return new Response('You can go back to Laundry Express now.', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
  if (req.method !== 'POST') return reply({ error: 'Not found' }, 404);
  const signature = req.headers.get('x-paystack-signature');
  if (signature) return await fromPaystack(req, signature);

  const { action, order, channel, email, back, laundry, bank } = await req.json().catch(() => ({}));
  const adminKey = req.headers.get('x-admin-key');
  if (adminKey) {
    if (mode === 'off') throw new Problem('Save the Paystack secret key in Supabase first');
    if (!isUuid(laundry)) throw new Problem('Laundry not found');
    return await split(adminKey, action, laundry, bank);
  }
  const user = await userOf(req);
  if (mode === 'off') throw new Problem('Payments are not set up yet. Try again later');
  if (!isUuid(order)) throw new Problem('Order not found');
  const status = await look(user, order);
  if (action !== 'start' || status !== 'open') return reply({ status, test: mode === 'test' });

  const p = await call<{ reference: string; amount: number; currency: string; email: string; order_number: number; subaccount: string | null; commission: number }>('start_payment',
    { p_user: user, p_order: order, p_channel: channel === 'bank_transfer' ? 'bank_transfer' : 'mobile_money', p_email: email ? String(email) : null, p_test: mode === 'test' });
  const after = new URL(`${Deno.env.get('SUPABASE_URL')}/functions/v1/paystack`);
  if (typeof back === 'string' && isOurs(back)) after.searchParams.set('back', back);
  const open = (share: object) => paystack<{ authorization_url: string }>('/transaction/initialize', {
    email: p.email, amount: p.amount, currency: p.currency, reference: p.reference, callback_url: after.href,
    // The way the person chose comes first. The others stay open, so nobody gets stuck.
    channels: channel === 'bank_transfer' ? ['bank_transfer', 'mobile_money', 'card'] : ['mobile_money', 'bank_transfer', 'card'],
    metadata: { order_number: p.order_number }, ...share,
  });
  // transaction_charge is what stays with us, in pesewas. The rest goes to the laundry. Paystack's fee comes out of our part.
  const page = await (p.subaccount ? open({ subaccount: p.subaccount, transaction_charge: p.commission, bearer: 'account' }).catch(async (e) => {
    if (!(e instanceof Refused)) throw e;
    // Paystack doesn't accept the split, but the customer can still pay. The money comes to us, and the Money page says what we owe.
    console.error('Paid without the split:', e);
    await call('payment_split', { p_reference: p.reference, p_amount: 0 });
    return open({});
  }) : open({})).catch(async (e) => {
    console.error(e);
    await call('payment_failed', { p_reference: p.reference });
    throw new Problem('We could not open the payment page. Try again in a minute');
  });
  return reply({ status: 'open', url: page!.authorization_url });
}));
