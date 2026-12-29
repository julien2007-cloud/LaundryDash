-- Paystack shares out each payment by itself: the laundry's part goes to its own payout account, our commission stays with us.
-- Each laundry needs a Paystack subaccount for that. A founder makes it on the laundry's page of the admin website.

-- Paystack keeps test and live subaccounts apart, so a laundry can have one of each.
create table public.laundry_splits (
  laundry_id uuid not null references public.laundries on delete cascade,
  mode text not null check (mode in ('live', 'test')),
  code text not null,
  bank text not null,
  -- The payout details it was made for. After a change, the split waits until a founder turns it on again.
  payout_key text not null,
  created_at timestamptz not null default now(),
  primary key (laundry_id, mode)
);
alter table public.laundry_splits enable row level security;
revoke all on public.laundry_splits from public, anon, authenticated;

-- What Paystack sends the laundry from this payment. Empty when all of it comes to us and we pay the laundry ourselves.
alter table public.payments add column split_amount int check (split_amount > 0);
-- Below zero is money a laundry gave back, for example after a refund.
alter table public.payouts drop constraint payouts_amount_check;
alter table public.payouts add constraint payouts_amount_check check (amount <> 0);

create function private.payout_key(p_laundry uuid) returns text
language sql stable security definer set search_path = '' as $$
  select concat_ws('|', payout_channel, payout_provider, payout_name, payout_number) from public.laundry_private where laundry_id = p_laundry
$$;

-- ── Taking a payment ────────────────────────────────────────────────────────

-- The same as before, plus the laundry's subaccount and what we keep.
create or replace function public.start_payment(p_user uuid, p_order uuid, p_channel text, p_email text, p_test boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_email text := nullif(lower(trim(coalesce(p_email, ''))), ''); v_code text;
  v_ref text := case when p_test then 'test-ps-' else 'ld-' end || gen_random_uuid(); -- the admin website marks test-… as a test
begin
  if not (select online_payments from public.app_settings) then raise exception 'Payments in the app are not open yet'; end if;
  select * into o from public.orders where id = p_order and student_id = p_user for update;
  if not found then raise exception 'Order not found'; end if;
  if o.status <> 'priced' or o.paid_at is not null or coalesce(o.final_price, 0) <= 0 then raise exception 'There is nothing to pay'; end if;
  if (select count(*) from public.payments where order_id = o.id and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'That is too many tries. Wait an hour, or ask Laundry Express for help';
  end if;
  v_email := coalesce(v_email, (select receipt_email from public.profiles where id = p_user),
    (select email from public.student_verifications where student_id = p_user and email_verified_at is not null));
  if v_email is null or length(v_email) > 100 or v_email !~ '^[^@\s]+@[a-z0-9-]+(\.[a-z0-9-]+)+$' then raise exception 'Enter an email address for your receipt'; end if;
  if nullif(trim(coalesce(p_email, '')), '') is not null then update public.profiles set receipt_email = v_email where id = p_user; end if;
  -- Paystack takes its fee (1.95%) from our part, so our part has to be bigger than that.
  if o.laundry_amount > 0 and o.commission_amount * 100 > o.final_price * 2 then
    select code into v_code from public.laundry_splits
      where laundry_id = o.laundry_id and mode = case when p_test then 'test' else 'live' end and payout_key = private.payout_key(o.laundry_id);
  end if;
  insert into public.payments (order_id, amount, channel, reference, split_amount)
    values (o.id, o.final_price, case p_channel when 'bank_transfer' then 'bank_transfer' else 'mobile_money' end::public.payment_channel, v_ref,
      case when v_code is not null then o.laundry_amount end);
  return jsonb_build_object('reference', v_ref, 'amount', o.final_price, 'currency', 'GHS', 'email', v_email, 'order_number', o.order_number,
    'subaccount', v_code, 'commission', o.commission_amount);
end $$;

-- What Paystack really sends the laundry from a payment. 0 means nothing, so we owe it ourselves.
create function public.payment_split(p_reference text, p_amount int) returns void
language sql security definer set search_path = '' as $$
  update public.payments set split_amount = nullif(greatest(p_amount, 0), 0) where reference = p_reference and status = 'pending'
$$;

-- ── What we owe ─────────────────────────────────────────────────────────────

-- The same as before, but what Paystack sent by itself counts as sent. It can go below zero: after a refund, the laundry owes us.
create or replace function private.laundry_balance(p_laundry uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('earned', e.n, 'sent', s.n + y.n, 'by_paystack', y.n, 'owed', e.n - s.n - y.n)
  from (select coalesce(sum(o.laundry_amount), 0)::int as n from public.orders o where o.laundry_id = p_laundry and o.paid_at is not null
      and not exists (select 1 from public.payments y where y.order_id = o.id and y.status = 'paid' and y.reference like 'test-%')) e,
    (select coalesce(sum(x.amount), 0)::int as n from public.payouts x where x.laundry_id = p_laundry) s,
    (select coalesce(sum(p.split_amount), 0)::int as n from public.payments p join public.orders o on o.id = p.order_id
      where o.laundry_id = p_laundry and p.status in ('paid', 'duplicate') and p.reference not like 'test-%') y
$$;

-- The same as before. An amount below zero saves money the laundry gave back.
create or replace function public.admin_add_payout(p_laundry uuid, p_amount int, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare l public.laundries; v_owed int; v_note text := left(trim(coalesce(p_note, '')), 200);
begin
  perform private.need_admin();
  select * into l from public.laundries where id = p_laundry for update;
  if not found then raise exception 'Laundry not found'; end if;
  v_owed := (private.laundry_balance(l.id)->>'owed')::int;
  if coalesce(p_amount, 0) = 0 then raise exception 'Enter how much you sent'; end if;
  if p_amount > 0 and p_amount > v_owed then raise exception 'You owe % %, so you can’t record more than that', l.name, private.money(greatest(v_owed, 0)); end if;
  if p_amount < 0 and p_amount < v_owed then raise exception '% owes you %, so you can’t record more than that', l.name, private.money(greatest(-v_owed, 0)); end if;
  insert into public.payouts (laundry_id, amount, note, admin_name) values (l.id, p_amount, v_note, private.this_admin());
  if p_amount > 0 then
    perform private.notify(l.owner_id, null, 'We sent you ' || private.money(p_amount), 'See it in Sales.');
    perform private.log_admin('Paid a laundry ' || private.money(p_amount), l.name);
  else
    perform private.notify(l.owner_id, null, 'We got ' || private.money(-p_amount) || ' back from you', 'See it in Sales.');
    perform private.log_admin('Got ' || private.money(-p_amount) || ' back from a laundry', l.name);
  end if;
end $$;

-- ── Turning the split on and off ────────────────────────────────────────────

-- For the admin website. "is_current" is false after the laundry changed its payout details.
create function public.admin_splits(p_laundry uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return (select coalesce(jsonb_agg(jsonb_build_object('mode', s.mode, 'bank', s.bank, 'created_at', s.created_at,
    'is_current', s.payout_key = private.payout_key(s.laundry_id))), '[]') from public.laundry_splits s where s.laundry_id = p_laundry);
end $$;

create function public.admin_stop_split(p_laundry uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  delete from public.laundry_splits where laundry_id = p_laundry;
  if not found then raise exception 'It is already off'; end if;
  perform private.log_admin('Turned off the automatic split', (select name from public.laundries where id = p_laundry));
end $$;

-- The next two are for the paystack function only, which passes on the founder's key.
create function public.split_details(p_laundry uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  perform private.need_admin();
  select jsonb_build_object('name', l.name, 'channel', p.payout_channel, 'provider', p.payout_provider, 'account_name', p.payout_name,
      'number', regexp_replace(p.payout_number, '\D', '', 'g'), 'payout_key', private.payout_key(l.id), 'commission', s.commission_percent)
    into r from public.laundries l join public.laundry_private p on p.laundry_id = l.id, public.app_settings s
    where l.id = p_laundry and l.status = 'active' and p.payout_channel is not null and p.payout_number <> '';
  if r is null then raise exception 'Approve this laundry first. It also needs its payout details'; end if;
  return r;
end $$;

create function public.save_split(p_laundry uuid, p_mode text, p_code text, p_bank text, p_payout_key text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_admin();
  if p_payout_key is distinct from private.payout_key(p_laundry) then raise exception 'The laundry has just changed its payout details. Check them and try again'; end if;
  insert into public.laundry_splits (laundry_id, mode, code, bank, payout_key) values (p_laundry, p_mode, p_code, p_bank, p_payout_key)
    on conflict (laundry_id, mode) do update set code = excluded.code, bank = excluded.bank, payout_key = excluded.payout_key, created_at = now();
  perform private.log_admin('Turned on the automatic split' || case when p_mode = 'test' then ' (test)' else '' end, (select name from public.laundries where id = p_laundry));
end $$;

revoke execute on function private.payout_key, private.laundry_balance from public, anon, authenticated;
revoke execute on function public.start_payment, public.payment_split, public.admin_add_payout, public.admin_splits, public.admin_stop_split,
  public.split_details, public.save_split from public, anon, authenticated;
grant execute on function public.start_payment, public.payment_split, public.split_details, public.save_split to service_role;
-- The website has no account, so it asks as "anon". Each function still refuses a request without a founder's key.
grant execute on function public.admin_add_payout, public.admin_splits, public.admin_stop_split to anon, authenticated;
