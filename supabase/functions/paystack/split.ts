// Makes a laundry's Paystack subaccount, so Paystack sends the laundry its part of each payment by itself.
// Only for the admin website: every request carries a founder's key, and the database checks it.
//   { action: 'split-banks', laundry }        the banks or networks Paystack can pay to
//   { action: 'split-check', laundry, bank }  the name Paystack has for the laundry's account, or null
//   { action: 'split-on', laundry, bank }     makes the subaccount and turns the split on
import { call, connect, Problem, reply } from '../_shared/server.ts';
import { mode, paystack, Refused } from './api.ts';

type Details = { name: string; channel: string; provider: string; account_name: string; number: string; payout_key: string; commission: number };
type Bank = { name: string; code: string; active?: boolean };

export async function split(adminKey: string, action: unknown, laundry: string, bank: unknown) {
  const as = connect({ 'x-admin-key': adminKey });
  const d = await call<Details>('split_details', { p_laundry: laundry }, as);
  const type = d.channel === 'mobile_money' ? 'mobile_money' : 'ghipss';
  const banks = ((await paystack<Bank[]>(`/bank?currency=GHS&type=${type}&perPage=100`)) ?? []).filter((b) => b.active !== false)
    .map(({ name, code }) => ({ name, code }));
  if (action === 'split-banks') return reply({ ...d, payout_key: undefined, banks });

  const to = banks.find((b) => b.code === bank);
  if (!to) throw new Problem('Choose the bank or network from the list');
  if (action === 'split-check') {
    // Paystack can't look up every kind of account. No name is not an error.
    const found = await paystack<{ account_name?: string }>(`/bank/resolve?account_number=${d.number}&bank_code=${encodeURIComponent(to.code)}`).catch(() => null);
    return reply({ name: found?.account_name ?? null });
  }
  if (action !== 'split-on') throw new Problem('Not found');
  const made = await paystack<{ subaccount_code: string }>('/subaccount', {
    business_name: d.name, settlement_bank: to.code, account_number: d.number, percentage_charge: Number(d.commission), description: 'Laundry Express',
  }).catch((e) => {
    console.error(e);
    throw new Problem(e instanceof Refused ? `Paystack said no: ${e.reason || 'check the account number and the bank'}` : 'Paystack did not answer. Try again in a minute');
  });
  await call('save_split', { p_laundry: laundry, p_mode: mode, p_code: made!.subaccount_code, p_bank: to.name, p_payout_key: d.payout_key }, as);
  return reply({ ok: true });
}
