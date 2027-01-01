// The way from one place to another, from Google's Routes API. Google's key stays here, never in the app.
//   { from: { lat, lng }, to: { lat, lng }, vehicle }
// Answers { road } with the way, { road: null } when Google knows no way, or { off: true } when the app should use its own roads:
// there is no key yet, today's free routes are used up, or Google refused.
import { answer, call, Problem, reply, userOf } from '../_shared/server.ts';
import { pick, question, type Reply } from './google.ts';

const KEY = Deno.env.get('GOOGLE_ROUTES_KEY')?.trim();
const API = Deno.env.get('GOOGLE_ROUTES_API') ?? 'https://routes.googleapis.com';
const FIELDS = ['distanceMeters', 'duration', 'staticDuration', 'warnings', 'legs.steps.polyline.encodedPolyline', 'legs.steps.staticDuration', 'legs.steps.navigationInstruction'];

/** A place in or near Ghana. Anything else isn't from our app. */
function place(v: unknown) {
  const { lat, lng } = (v ?? {}) as { lat?: unknown; lng?: unknown };
  if (typeof lat !== 'number' || typeof lng !== 'number' || !(lat > 4 && lat < 12 && lng > -4 && lng < 2)) throw new Problem('That place is outside the area we ride in');
  return { lat, lng };
}

const askGoogle = (body: unknown) => fetch(`${API}/directions/v2:computeRoutes`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': KEY!, 'X-Goog-FieldMask': FIELDS.map((f) => `routes.${f}`).join() },
  body: JSON.stringify(body),
  signal: AbortSignal.timeout(8000),
});

Deno.serve((req) => answer(async () => {
  if (req.method === 'OPTIONS') return reply({});
  if (req.method !== 'POST') return reply({ error: 'Not found' }, 404);
  const user = await userOf(req);
  const b = await req.json().catch(() => ({}));
  const [from, to] = [place(b.from), place(b.to)];
  const vehicle = ['motorbike', 'car', 'bicycle', 'foot'].includes(b.vehicle) ? b.vehicle : 'motorbike';
  if (!KEY || !(await call<boolean>('use_route', { p_user: user }))) return reply({ off: true });
  let res = await askGoogle(question(from, to, vehicle, true));
  // The shorter ways are a newer part of Google's service. If it doesn't accept them here, the usual way still works.
  if (res.status === 400) { console.error('Google refused the shorter ways:', await res.text()); res = await askGoogle(question(from, to, vehicle, false)); }
  if (!res.ok) { console.error(`Google answered ${res.status}:`, await res.text()); return reply({ off: true }); }
  return reply({ road: pick(await res.json() as Reply, vehicle) });
}));
