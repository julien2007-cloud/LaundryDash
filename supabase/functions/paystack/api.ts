// Talks to Paystack with the key saved in Supabase.
const API = Deno.env.get('PAYSTACK_API') ?? 'https://api.paystack.co'; // changed only in tests
export const key = (Deno.env.get('PAYSTACK_SECRET_KEY') ?? '').trim(); // a copied key often brings a space or a new line
export const mode = key.startsWith('sk_live_') ? 'live' : key.startsWith('sk_test_') ? 'test' : 'off';

/** Paystack understood the request and said no, so nothing was made. */
export class Refused extends Error {
  constructor(message: string, public reason: string) { super(message); }
}

export async function paystack<T>(path: string, body?: unknown): Promise<T | null> {
  const r = await fetch(API + path, {
    method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
  });
  const json = await r.json().catch(() => null);
  if (r.ok && json?.status) return json.data as T;
  if (!body && (r.status === 404 || r.status === 400)) return null; // Paystack does not know this reference
  const message = `Paystack ${path.split('?')[0]}: ${r.status} ${json?.message ?? ''}`;
  throw r.status === 400 || r.status === 404 || r.status === 422 ? new Refused(message, json?.message ?? '') : new Error(message);
}
