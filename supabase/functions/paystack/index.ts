// Starts a Paystack payment, and records it only after Paystack itself says the money arrived.
// Secret it needs: PAYSTACK_SECRET_KEY. sk_test_… takes no real money, sk_live_… does. See README.md.
//   POST from the app      { action: 'start' | 'check', order }
//   POST from Paystack     a signed message when someone has paid (the webhook)
//   GET  ?back=…           where Paystack sends the browser afterwards. It opens the app again.
//   GET  ?mode             says if real money is on, for the admin website. Never says the key.
import { answer, call, Problem, reply, userOf } from '../_shared/server.ts';

const API = Deno.env.get('PAYSTACK_API') ?? 'https://api.paystack.co'; // changed only in tests
const key = (Deno.env.get('PAYSTACK_SECRET_KEY') ?? '').trim(); // a copied key often brings a space or a new line
const mode = key.startsWith('sk_live_') ? 'live' : key.startsWith('sk_test_') ? 'test' : 'off';
type Paid = { status: string; reference: string; amount: number; requested_amount?: number | null; currency: string; channel: string };
type Open = { paid: boolean; references: { reference: string; seconds: number }[] } | null;

async function paystack<T>(path: string, body?: unknown): Promise<T | null> {
  const r = await fetch(API + path, {
    method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
  });
  const json = await r.json().catch(() => null);
  if (r.ok && json?.status) return json.data as T;
  if (!body && (r.status === 404 || r.status === 400)) return null; // Paystack does not know this reference
  throw new Error(`Paystack ${path}: ${r.status} ${json?.message ?? ''}`);
}

/** Asks Paystack what happened to one payment and records it. */
async function settle(reference: string): Promise<'paid' | 'processing' | 'open'> {
  const t = await paystack<Paid>(`/transaction/verify/${encodeURIComponent(reference)}`);
  if (!t) return 'open';
  if (t.status === 'success') {
    // If Paystack is set to let customers pay its fee, `amount` is our price plus that fee and `requested_amount` is our price.
    // Someone who paid less than our price never counts as paid.
    const price = t.requested_amount && t.amount > t.requested_amount ? t.requested_amount : t.amount;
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

  const user = await userOf(req);
  if (mode === 'off') throw new Problem('Payments are not set up yet. Try again later');
  const { action, order, channel, email, back } = await req.json().catch(() => ({}));
  if (!isUuid(order)) throw new Problem('Order not found');
  const status = await look(user, order);
  if (action !== 'start' || status !== 'open') return reply({ status, test: mode === 'test' });

  const p = await call<{ reference: string; amount: number; currency: string; email: string; order_number: number }>('start_payment',
    { p_user: user, p_order: order, p_channel: channel === 'bank_transfer' ? 'bank_transfer' : 'mobile_money', p_email: email ? String(email) : null, p_test: mode === 'test' });
  const after = new URL(`${Deno.env.get('SUPABASE_URL')}/functions/v1/paystack`);
  if (typeof back === 'string' && isOurs(back)) after.searchParams.set('back', back);
  const page = await paystack<{ authorization_url: string }>('/transaction/initialize', {
    email: p.email, amount: p.amount, currency: p.currency, reference: p.reference, callback_url: after.href,
    // The way the person chose comes first. The others stay open, so nobody gets stuck.
    channels: channel === 'bank_transfer' ? ['bank_transfer', 'mobile_money', 'card'] : ['mobile_money', 'bank_transfer', 'card'],
    metadata: { order_number: p.order_number },
  }).catch(async (e) => {
    console.error(e);
    await call('payment_failed', { p_reference: p.reference });
    throw new Problem('We could not open the payment page. Try again in a minute');
  });
  return reply({ status: 'open', url: page!.authorization_url });
}));
