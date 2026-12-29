// Shared by the server functions. They run on Supabase, not on the phone.
import { createClient } from 'npm:@supabase/supabase-js@2';

/** Supabase gives every function its own project's keys. Newer projects have a list of keys, older ones a single key. */
const list = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}') as Record<string, string>;
const secret = list.default ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
export const connect = (headers: Record<string, string> = {}) => createClient(Deno.env.get('SUPABASE_URL')!, secret!, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers } });
export const db = connect();

/** A problem the person can read and act on. Any other error stays in the logs. */
export class Problem extends Error {}

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, x-admin-key, apikey, content-type, x-retry-count, x-region',
  'Content-Type': 'application/json',
};
export const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });

/** Runs a request and turns problems into a message for the app. */
export async function answer(work: () => Promise<Response>) {
  try {
    return await work();
  } catch (e) {
    if (e instanceof Problem) return reply({ error: e.message }, 400);
    console.error(e);
    return reply({ error: 'Something went wrong on our side. Try again in a minute' }, 500);
  }
}

/** Who is asking. The app sends the person's own sign-in with every request. */
export async function userOf(req: Request) {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  const { data } = await db.auth.getUser(token);
  if (!data.user) throw new Problem('Sign in again to do this');
  return data.user.id;
}

/** Calls a database function that only the server may use. */
export async function call<T>(fn: string, args: Record<string, unknown>, as = db) {
  const { data, error } = await as.rpc(fn, args);
  if (error?.code === 'P0001') throw new Problem(error.message); // written for people, in the database function
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}
