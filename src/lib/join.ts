import { call } from './supabase';

const WRONG = 'That code doesn’t match. Check it with your laundry';
const EXPIRED = 'There is no working code for your number. Ask your laundry for a new one';
export type Invite = { laundry?: string; address?: string; problem?: string };

/** Whose code this is, before joining. A wrong code uses up one of the 5 tries. */
export async function checkInvite(code: string): Promise<Invite> {
  const { result, laundry, address } = await call<{ result: 'found' | 'wrong' | 'expired'; laundry?: string; address?: string }>('check_invite', { p_code: code });
  return result === 'found' ? { laundry, address } : { problem: result === 'wrong' ? WRONG : EXPIRED };
}

/** Links this rider to the laundry that invited them. Returns what went wrong, or null once joined. */
export async function joinLaundry(code: string): Promise<string | null> {
  const result = await call<'joined' | 'wrong' | 'expired'>('join_laundry', { p_code: code });
  if (result === 'joined') return null;
  return result === 'wrong' ? WRONG : EXPIRED;
}
