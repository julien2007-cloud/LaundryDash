-- What a real launch needs: getting back into an account, alerts to read, help and reports, ratings,
-- refunds, payouts, accounts on hold, order notes and safer chats.

-- ── New columns and tables ──────────────────────────────────────────────────

alter table public.app_settings
  -- Shown on the Help page, also before sign-in. Empty ones are left out.
  add column support_phone text not null default '',
  add column support_whatsapp text not null default '',
  add column support_email text not null default '';

alter table public.profiles
  -- Where a code goes when this person forgets their password. Set only after they confirm it.
  add column recovery_email text,
  add column terms_accepted_at timestamptz,
  -- A founder has stopped this account from ordering, riding or opening.
  add column on_hold_at timestamptz,
  add column on_hold_note text;

alter table public.orders
  add column note text not null default '' check (char_length(note) <= 200),
  -- Why the founders cancelled it. The customer and the laundry can read it.
  add column cancel_note text;

alter table public.payments add column refunded_at timestamptz;

-- Which page an alert opens when it is not an order: 'help' or 'chat/<trip>'.
alter table public.notifications add column link text;
alter publication supabase_realtime add table public.notifications;

-- Codes for a recovery email and for a new password. Only a scrambled copy of the code is kept.
create table public.account_codes (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles on delete cascade,
  kind text not null check (kind in ('email', 'password')),
  -- Null when a founder made the code and says it on the phone.
  email text,
  code_hash text not null,
  tries int not null default 0,
  used_at timestamptz,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index on public.account_codes (user_id, kind, id desc);

create table public.ratings (
  order_id uuid primary key references public.orders on delete cascade,
  student_id uuid references public.profiles on delete set null,
  laundry_id uuid not null references public.laundries on delete cascade,
  rider_id uuid references public.riders on delete set null,
  laundry_stars int not null check (laundry_stars between 1 and 5),
  rider_stars int check (rider_stars between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 500),
  created_at timestamptz not null default now()
);
create index on public.ratings (laundry_id, created_at desc);
create index on public.ratings (rider_id);

create table public.problems (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  order_id uuid references public.orders on delete set null,
  -- Set when a chat is reported, so the founders can read that chat.
  trip_id uuid references public.trips on delete set null,
  kind text not null check (kind in ('missing', 'damaged', 'late', 'count', 'payment', 'behaviour', 'chat', 'account', 'other')),
  message text not null check (char_length(message) between 1 and 1000),
  photo text unique,
  answer text,
  answered_at timestamptz,
  answered_by text,
  created_at timestamptz not null default now()
);
create index on public.problems (user_id, created_at desc);
create index on public.problems (created_at) where answered_at is null;

-- Someone who does not want more messages in this chat.
create table public.chat_blocks (
  trip_id uuid not null references public.trips on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);

-- Money the founders have sent to a laundry.
create table public.payouts (
  id uuid primary key default gen_random_uuid(),
  laundry_id uuid not null references public.laundries on delete cascade,
  amount int not null check (amount > 0),
  note text not null default '',
  admin_name text not null,
  created_at timestamptz not null default now()
);
create index on public.payouts (laundry_id, created_at desc);

-- One reminder for each thing the customer has to do.
create table public.order_reminders (
  order_id uuid not null references public.orders on delete cascade,
  status public.order_status not null,
  created_at timestamptz not null default now(),
  primary key (order_id, status)
);

alter table public.account_codes enable row level security;
alter table public.ratings enable row level security;
alter table public.problems enable row level security;
alter table public.chat_blocks enable row level security;
alter table public.payouts enable row level security;
alter table public.order_reminders enable row level security;
-- All of these are read and written through the functions below only.
revoke all on public.account_codes, public.ratings, public.problems, public.chat_blocks, public.payouts, public.order_reminders from public, anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('problem-photos', 'problem-photos', false, 5242880, array['image/jpeg', 'image/png'])
on conflict (id) do nothing;
create policy "people add photos of a problem" on storage.objects for insert to authenticated
  with check (bucket_id = 'problem-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "people see photos of their problem" on storage.objects for select to authenticated
  using (bucket_id = 'problem-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "people remove photos of their problem" on storage.objects for delete to authenticated
  using (bucket_id = 'problem-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy "admins see private files" on storage.objects;
create policy "admins see private files" on storage.objects for select to anon, authenticated
  using (bucket_id in ('student-ids', 'scale-photos', 'laundry-documents', 'rider-photos', 'rider-documents', 'problem-photos')
    and (select private.is_admin()));

-- ── Alerts ──────────────────────────────────────────────────────────────────

create function private.notify_link(p_user uuid, p_order uuid, p_title text, p_message text, p_link text) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, order_id, title, message, link)
  select p_user, p_order, p_title, p_message, p_link where p_user is not null
$$;

-- The same as before, and the phone also learns which page to open.
create or replace function private.send_push() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_token text;
begin
  select push_token into v_token from public.profiles where id = new.user_id;
  if v_token is not null then
    perform net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      headers := '{"Content-Type": "application/json"}'::jsonb,
      body := jsonb_build_object('to', v_token, 'title', new.title, 'body', new.message,
        'sound', 'default', 'priority', 'high', 'channelId', 'orders',
        'data', jsonb_build_object('orderId', new.order_id, 'link', new.link)));
  end if;
  return null;
exception when others then
  raise warning 'push failed: %', sqlerrm;  -- an alert must never undo an order change
  return null;
end $$;

-- ── Getting back into an account ────────────────────────────────────────────

create function private.new_code() returns text language sql volatile set search_path = '' as $$
  select lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint) % 1000000)::text, 6, '0')
$$;

-- Makes a code for a recovery email. Only the server may call this, because it returns the code.
create function public.start_recovery_email(p_user uuid, p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(trim(coalesce(p_email, ''))); v_code text := private.new_code(); v_wait int;
begin
  perform 1 from public.profiles where id = p_user for update;
  if not found then raise exception 'Sign in again to do this'; end if;
  if length(v_email) > 100 or v_email !~ '^[^@\s,;<>"]+@[a-z0-9-]+(\.[a-z0-9-]+)+$' then raise exception 'Enter an email address, like you@gmail.com'; end if;
  select 60 - floor(extract(epoch from now() - max(created_at)))::int into v_wait from public.account_codes where user_id = p_user and kind = 'email';
  if v_wait > 0 then raise exception 'Wait % seconds, then ask for a new code', v_wait; end if;
  if (select count(*) from public.account_codes where kind = 'email' and (user_id = p_user or email = v_email) and created_at > now() - interval '1 day') >= 5 then
    raise exception 'That is 5 codes in one day. Try again tomorrow';
  end if;
  insert into public.account_codes (user_id, kind, email, code_hash, expires_at)
    values (p_user, 'email', v_email, private.mail_code_hash(p_user, v_code), now() + interval '15 minutes');
  return jsonb_build_object('email', v_email, 'code', v_code);
end $$;

-- Tries a code. It never raises after a try, because that would undo the count of tries.
create function private.try_code(p_user uuid, p_kind text, p_code text) returns public.account_codes
language plpgsql security definer set search_path = '' as $$
declare c public.account_codes;
begin
  select * into c from public.account_codes where user_id = p_user and kind = p_kind order by id desc limit 1 for update;
  if not found or c.used_at is not null or c.expires_at < now() then return null; end if;
  if c.tries < 5 and c.code_hash = private.mail_code_hash(p_user, regexp_replace(coalesce(p_code, ''), '\D', '', 'g')) then
    update public.account_codes set used_at = now() where id = c.id returning * into c;
    return c;
  end if;
  update public.account_codes set tries = least(tries + 1, 6) where id = c.id returning * into c;
  return c;
end $$;
create function private.code_result(c public.account_codes) returns text language sql immutable set search_path = '' as $$
  select case when c.id is null then 'expired' when c.used_at is not null then 'ok' when c.tries > 5 then 'too_many' else 'wrong' end
$$;

-- Returns 'ok', 'wrong', 'expired' or 'too_many'.
create function public.confirm_recovery_email(p_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare c public.account_codes := private.try_code(auth.uid(), 'email', p_code);
begin
  if private.code_result(c) = 'ok' then update public.profiles set recovery_email = c.email where id = auth.uid(); end if;
  return private.code_result(c);
end $$;

-- Returns null when there is nothing to send, and the app says the same either way.
create function public.start_password_reset(p_phone text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.profiles; v_email text; v_code text := private.new_code();
begin
  select * into p from public.profiles where phone = private.phone_key(coalesce(p_phone, '')) and phone <> '' for update;
  if not found then return null; end if;
  v_email := coalesce(p.recovery_email, (select email from public.student_verifications where student_id = p.id and email_verified_at is not null));
  if v_email is null then return null; end if;
  if exists (select 1 from public.account_codes where user_id = p.id and kind = 'password' and created_at > now() - interval '1 minute')
    -- A code that a founder has just read out keeps working.
    or exists (select 1 from public.account_codes where user_id = p.id and kind = 'password' and email is null and used_at is null and expires_at > now())
    or (select count(*) from public.account_codes where user_id = p.id and kind = 'password' and email is not null and created_at > now() - interval '1 day') >= 5
  then return null; end if;
  insert into public.account_codes (user_id, kind, email, code_hash, expires_at)
    values (p.id, 'password', v_email, private.mail_code_hash(p.id, v_code), now() + interval '15 minutes');
  return jsonb_build_object('user', p.id, 'email', v_email, 'code', v_code);
end $$;

-- The server calls this, then sets the new password for the user it returns.
create function public.use_password_code(p_phone text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; c public.account_codes;
begin
  select id into v_user from public.profiles where phone = private.phone_key(coalesce(p_phone, '')) and phone <> '';
  if v_user is null then return '{"result": "wrong"}'; end if;
  c := private.try_code(v_user, 'password', p_code);
  -- "expired" would tell a stranger that the number has an account.
  return jsonb_build_object('result', case private.code_result(c) when 'expired' then 'wrong' else private.code_result(c) end,
    'user', case when private.code_result(c) = 'ok' then v_user end);
end $$;

-- Takes back a code whose email could not be sent, or opens a used one again when the password could not be saved.
create function public.undo_account_code(p_user uuid, p_kind text, p_used boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  select max(id) into v_id from public.account_codes where user_id = p_user and kind = p_kind;
  if p_used then update public.account_codes set used_at = null where id = v_id;
  else delete from public.account_codes where id = v_id; end if;
end $$;

-- A name that a founder or a laundry has checked against an ID stays as it is.
create function public.change_my_name(p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
begin
  if char_length(v_name) not between 3 and 100 then raise exception 'Enter your full name'; end if;
  if exists (select 1 from public.student_verifications where student_id = auth.uid() and status in ('pending', 'approved'))
    or exists (select 1 from public.riders where id = auth.uid() and setup_done_at is not null) then
    raise exception 'Your name was checked with your ID. Ask us in Help to change it';
  end if;
  update public.profiles set full_name = v_name where id = auth.uid();
  if not found then raise exception 'Sign in again to do this'; end if;
end $$;
revoke update (full_name) on public.profiles from authenticated;

-- Runs after new_user, which makes the profile. The app sends terms once the person has agreed.
create function private.save_terms() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.raw_user_meta_data->>'terms' = 'yes' then update public.profiles set terms_accepted_at = now() where id = new.id; end if;
  return new;
end $$;
create trigger save_terms after insert on auth.users for each row execute function private.save_terms();

-- ── Accounts on hold, and order notes ───────────────────────────────────────

create function private.not_on_hold() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if exists (select 1 from public.profiles where id = auth.uid() and on_hold_at is not null) then
    raise exception 'Your account is on hold. Open Help to talk to us';
  end if;
end $$;

alter function public.place_order(uuid, jsonb, int, int, uuid) set schema private;
alter function private.place_order(uuid, jsonb, int, int, uuid) rename to make_order;
create function public.place_order(p_laundry uuid, p_items jsonb, p_price_per_kg int, p_transport_fee int, p_package uuid default null, p_note text default '') returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_note text := trim(coalesce(p_note, ''));
begin
  perform private.not_on_hold();
  if char_length(v_note) > 200 then raise exception 'Keep your note under 200 characters'; end if;
  v_id := private.make_order(p_laundry, p_items, p_price_per_kg, p_transport_fee, p_package);
  if v_note <> '' then update public.orders set note = v_note where id = v_id; end if;
  return v_id;
end $$;

alter function public.set_online(boolean) set schema private;
alter function private.set_online(boolean) rename to set_rider_online;
create function public.set_online(p_online boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_online then perform private.not_on_hold(); end if;
  perform private.set_rider_online(p_online);
end $$;

alter function public.open_laundry(boolean) set schema private;
alter function private.open_laundry(boolean) rename to set_laundry_open;
create function public.open_laundry(p_open boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_open then perform private.not_on_hold(); end if;
  perform private.set_laundry_open(p_open);
end $$;

-- The same as before, and each trip carries the customer's note.
alter function public.rider_home() set schema private;
alter function private.rider_home() rename to rider_home_before_notes;
create function public.rider_home() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb := private.rider_home_before_notes();
begin
  if jsonb_typeof(r->'trips') is distinct from 'array' then return r; end if;
  return jsonb_set(r, '{trips}', (select coalesce(jsonb_agg(x.trip || jsonb_build_object('note',
      (select o.note from public.trips t join public.orders o on o.id = t.order_id where t.id = (x.trip->>'id')::uuid)) order by x.n), '[]')
    from jsonb_array_elements(r->'trips') with ordinality x(trip, n)));
end $$;

-- ── Money that goes back, and money for the laundries ───────────────────────

-- A second payment for one order, or a payment for an order that was cancelled.
create function private.refund_due(y public.payments) returns boolean
language sql stable security definer set search_path = '' as $$
  select y.refunded_at is null and (y.status = 'duplicate'
    or (y.status = 'paid' and exists (select 1 from public.orders o where o.id = y.order_id and o.status = 'cancelled')))
$$;

-- The same as before, but money for a cancelled order never makes it paid. It waits for a refund.
create or replace function public.mark_paid(p_reference text, p_amount int, p_currency text, p_channel text) returns text
language plpgsql security definer set search_path = '' as $$
declare p public.payments; o public.orders; v_pays boolean;
begin
  select * into p from public.payments where reference = p_reference;
  if not found then return 'unknown'; end if;
  select * into o from public.orders where id = p.order_id for update;
  select * into p from public.payments where id = p.id for update;
  if p.status in ('paid', 'duplicate') then return p.status::text; end if;
  if p_amount is distinct from p.amount or p_currency is distinct from p.currency then
    raise warning 'payment % does not match: % %', p_reference, p_amount, p_currency;
    return 'mismatch';
  end if;
  v_pays := o.paid_at is null and o.status <> 'cancelled';
  update public.payments set paid_at = now(),
    status = case when v_pays then 'paid' else 'duplicate' end::public.payment_status, -- duplicate = refund it
    channel = case p_channel when 'mobile_money' then 'mobile_money' when 'bank_transfer' then 'bank_transfer' else 'other' end::public.payment_channel
    where id = p.id;
  if not v_pays then return 'duplicate'; end if;
  update public.orders set paid_at = now() where id = o.id;
  perform private.notify(private.laundry_owner(o.laundry_id), o.id, 'Order ' || o.order_number || ' is paid', 'You can start washing.');
  return 'paid';
end $$;

-- What a laundry has earned and what the founders have sent. Practice payments don't count, because no money came in.
create function private.laundry_balance(p_laundry uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('earned', e.n, 'sent', s.n, 'owed', e.n - s.n)
  from (select coalesce(sum(o.laundry_amount), 0)::int as n from public.orders o where o.laundry_id = p_laundry and o.paid_at is not null
      and not exists (select 1 from public.payments y where y.order_id = o.id and y.status = 'paid' and y.reference like 'test-%')) e,
    (select coalesce(sum(x.amount), 0)::int as n from public.payouts x where x.laundry_id = p_laundry) s
$$;

alter function public.laundry_sales(date) set schema private;
alter function private.laundry_sales(date) rename to read_laundry_sales;
create function public.laundry_sales(p_day date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v uuid := private.need_laundry();
begin
  return private.read_laundry_sales(p_day) || jsonb_build_object('balance', private.laundry_balance(v),
    'payouts', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]')
      from (select id, amount, note, created_at from public.payouts where laundry_id = v order by created_at desc limit 5) x));
end $$;

-- ── Ratings ─────────────────────────────────────────────────────────────────

create function private.rating_of(p_laundry uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('stars', round(avg(laundry_stars), 1), 'count', count(*)) from public.ratings where laundry_id = p_laundry
$$;

create function public.rate_order(p_order uuid, p_laundry_stars int, p_rider_stars int default null, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders := private.my_student_order(p_order); v_rider uuid;
begin
  if o.status <> 'delivered' then raise exception 'You can rate this order once your clothes are back'; end if;
  if o.delivered_at < now() - interval '30 days' then raise exception 'You can rate an order for 30 days'; end if;
  if p_laundry_stars is null or p_laundry_stars not between 1 and 5 or p_rider_stars not between 1 and 5 then raise exception 'Choose 1 to 5 stars'; end if;
  if char_length(coalesce(p_comment, '')) > 500 then raise exception 'Keep your comment under 500 characters'; end if;
  select rider_id into v_rider from public.trips where order_id = o.id and kind = 'return' and status = 'done' order by done_at desc limit 1;
  insert into public.ratings (order_id, student_id, laundry_id, rider_id, laundry_stars, rider_stars, comment)
    values (o.id, o.student_id, o.laundry_id, v_rider, p_laundry_stars, case when v_rider is not null then p_rider_stars end, trim(coalesce(p_comment, '')))
    on conflict (order_id) do nothing;
  if not found then raise exception 'You have already rated this order'; end if;
  perform private.notify(private.laundry_owner(o.laundry_id), o.id, 'Order ' || o.order_number || ' was rated',
    'The customer gave you ' || p_laundry_stars || case when p_laundry_stars = 1 then ' star.' else ' stars.' end);
end $$;

-- The laundry's own ratings. Comments are for the laundry and the founders. Other customers only see the average.
create function public.laundry_ratings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v uuid := private.need_laundry();
begin
  return private.rating_of(v) || jsonb_build_object('ratings', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]')
    from (select r.order_id, o.order_number, r.laundry_stars as stars, r.comment, r.created_at from public.ratings r join public.orders o on o.id = r.order_id
      where r.laundry_id = v order by r.created_at desc limit 100) x));
end $$;

drop function public.open_laundries();
create function public.open_laundries()
returns table (id uuid, name text, price_per_kg int, wash_minutes int, transport_fee int, riders_online int,
  lat double precision, lng double precision, address text, gps_address text, opens_at time, closes_at time, open_days int[],
  photos jsonb, packages jsonb, rating jsonb)
language sql stable security definer set search_path = '' as $$
  select l.id, l.name, l.price_per_kg, l.wash_minutes, l.transport_fee,
    (select count(*)::int from public.riders r where r.laundry_id = l.id and r.is_online), l.lat, l.lng,
    l.address, l.gps_address, l.opens_at, l.closes_at, l.open_days,
    (select coalesce(jsonb_agg(f.photo order by f.id), '[]') from public.laundry_photos f where f.laundry_id = l.id),
    (select coalesce(jsonb_agg(to_jsonb(k) - 'laundry_id' - 'created_at' order by k.created_at), '[]')
      from public.laundry_packages k where k.laundry_id = l.id),
    private.rating_of(l.id)
  from public.laundries l where l.is_open and l.status = 'active' and auth.uid() is not null
  order by 6 desc, l.price_per_kg, l.name
$$;

-- The same as before, plus the note, the rating, and what happened to the money of a cancelled order.
create or replace function public.get_order(p_order uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb := private.order_for_app(p_order); -- checks who is asking
begin
  if r->>'student_id' = auth.uid()::text and r->>'status' = 'priced' then
    r := r || jsonb_build_object('payment_started', exists (select 1 from public.payments
      where order_id = p_order and status = 'pending' and created_at > now() - interval '30 minutes'));
  end if;
  return r || (select jsonb_build_object('note', o.note, 'cancel_note', o.cancel_note) from public.orders o where o.id = p_order) || jsonb_build_object(
    'rating', (select jsonb_build_object('laundry', laundry_stars, 'rider', rider_stars, 'comment', comment) from public.ratings where order_id = p_order),
    'refund', case when r->>'student_id' = auth.uid()::text then (select jsonb_build_object('amount', sum(y.amount), 'sent', bool_and(y.refunded_at is not null))
      from public.payments y where y.order_id = p_order and (y.refunded_at is not null or private.refund_due(y)) having count(*) > 0) end);
end $$;

-- ── Help ────────────────────────────────────────────────────────────────────

create function public.support_contact() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('phone', support_phone, 'whatsapp', support_whatsapp, 'email', support_email) from public.app_settings
$$;

create function public.report_problem(p_kind text, p_message text, p_order uuid default null, p_trip uuid default null, p_photo text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_message text := trim(coalesce(p_message, '')); v_order uuid := p_order;
begin
  perform 1 from public.profiles where id = v_me for update;
  if not found then raise exception 'Sign in first'; end if;
  if v_message = '' then raise exception 'Tell us what happened'; end if;
  if char_length(v_message) > 1000 then raise exception 'Keep it under 1000 characters'; end if;
  if p_trip is not null then
    if not private.in_chat(p_trip) then raise exception 'Chat not found'; end if;
    select order_id into v_order from public.trips where id = p_trip;
  elsif p_order is not null and not exists (select 1 from public.orders o where o.id = p_order and (o.student_id = v_me
      or (o.laundry_id = private.my_laundry() and o.placed_at is not null)
      or exists (select 1 from public.trips t where t.order_id = o.id and t.rider_id = v_me))) then
    raise exception 'Order not found';
  end if;
  if p_photo is not null and not exists (select 1 from storage.objects where bucket_id = 'problem-photos' and name = p_photo
      and (storage.foldername(name))[1] = v_me::text) then raise exception 'Add the photo again'; end if;
  if (select count(*) from public.problems where user_id = v_me and created_at > now() - interval '1 day') >= 10 then
    raise exception 'That is 10 reports in one day. Call us instead';
  end if;
  insert into public.problems (user_id, order_id, trip_id, kind, message, photo) values (v_me, v_order, p_trip, coalesce(p_kind, 'other'), v_message, p_photo);
end $$;

create function public.my_problems() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]') from (
    select p.id, p.kind, p.message, p.answer, p.answered_at, p.created_at, o.order_number
    from public.problems p left join public.orders o on o.id = p.order_id where p.user_id = auth.uid() order by p.created_at desc limit 50) x
$$;

-- ── Chat: stop messages ─────────────────────────────────────────────────────

create function public.block_chat(p_trip uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.in_chat(p_trip) then raise exception 'Chat not found'; end if;
  if p_on then insert into public.chat_blocks (trip_id, user_id) values (p_trip, auth.uid()) on conflict do nothing;
  else delete from public.chat_blocks where trip_id = p_trip and user_id = auth.uid(); end if;
end $$;

-- The same as before, but not into a stopped chat, and the alert opens the chat.
create or replace function public.send_message(p_trip uuid, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.trips; o public.orders;
  v_me uuid := auth.uid();
  v_name text;
  v_body text := regexp_replace(coalesce(p_body, ''), '^\s+|\s+$', '', 'g');
begin
  if not private.in_chat(p_trip) then raise exception 'Chat not found'; end if;
  select * into t from public.trips where id = p_trip;
  select * into o from public.orders where id = t.order_id;
  if t.status not in ('accepted', 'collected') then raise exception 'This trip is over, so the chat is closed'; end if;
  if exists (select 1 from public.chat_blocks where trip_id = t.id) then raise exception 'Messages are stopped in this chat. You can still call'; end if;
  if v_body = '' then raise exception 'Write a message first'; end if;
  if char_length(v_body) > 500 then raise exception 'Keep your message under 500 characters'; end if;
  if (select count(*) from public.messages where sender_id = v_me and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'Wait a moment before you send more messages';
  end if;
  insert into public.messages (trip_id, sender_id, body) values (t.id, v_me, v_body);
  select full_name into v_name from public.profiles where id = v_me;
  if v_me = t.rider_id then
    perform private.notify_link(o.student_id, o.id, v_name || ', your rider', v_body, 'chat/' || t.id);
  else
    perform private.notify_link(t.rider_id, o.id, v_name || ', order ' || o.order_number, v_body, 'chat/' || t.id);
  end if;
end $$;

-- The same as before. Reading a chat also reads its alerts.
alter function public.get_chat(uuid, boolean) set schema private;
alter function private.get_chat(uuid, boolean) rename to read_chat;
create function public.get_chat(p_trip uuid, p_seen boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb := private.read_chat(p_trip, p_seen); -- checks who is asking
begin
  if p_seen then update public.notifications set read_at = now() where user_id = auth.uid() and link = 'chat/' || p_trip and read_at is null; end if;
  return r || jsonb_build_object('stopped', exists (select 1 from public.chat_blocks where trip_id = p_trip),
    'stopped_by_me', exists (select 1 from public.chat_blocks where trip_id = p_trip and user_id = auth.uid()));
end $$;

-- ── Once an hour ────────────────────────────────────────────────────────────

-- Washing waits for the customer, so remind them once. Old alerts and codes are removed.
create function private.every_hour() returns void
language plpgsql security definer set search_path = '' as $$
declare o record;
begin
  if extract(hour from now() at time zone 'Africa/Accra') between 8 and 20 then
    for o in insert into public.order_reminders (order_id, status)
        select x.id, x.status from public.orders x where x.updated_at < now() - interval '3 hours' and x.student_id is not null
          and ((x.status = 'priced' and x.paid_at is null) or x.status = 'weight_check')
        on conflict do nothing returning order_id, status
    loop
      perform private.notify(x.student_id, x.id,
          case when o.status = 'priced' then 'Pay for order ' else 'Check the weight of order ' end || x.order_number,
          case when o.status = 'priced' then 'Your clothes are weighed. Washing starts once you pay.' else 'Your laundry is waiting for your answer before it washes.' end)
        from public.orders x where x.id = o.order_id;
    end loop;
  end if;
  delete from public.notifications where created_at < now() - interval '90 days';
  delete from public.account_codes where created_at < now() - interval '7 days';
end $$;
select cron.schedule('every-hour', '5 * * * *', 'select private.every_hour()');

-- ── The admin website ───────────────────────────────────────────────────────

create function private.account_json(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'name', p.full_name, 'on_hold_at', p.on_hold_at, 'on_hold_note', p.on_hold_note,
    'can_reset_by_email', p.recovery_email is not null or exists (select 1 from public.student_verifications v where v.student_id = p.id and v.email_verified_at is not null))
  from public.profiles p where p.id = p_user
$$;

create function public.admin_hold_account(p_user uuid, p_on boolean, p_reason text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare p public.profiles; v_reason text := left(trim(coalesce(p_reason, '')), 300);
begin
  perform private.need_admin();
  select * into p from public.profiles where id = p_user for update;
  if not found then raise exception 'Account not found'; end if;
  if p_on and v_reason = '' then raise exception 'Write why, so the person knows'; end if;
  update public.profiles set on_hold_at = case when p_on then now() end, on_hold_note = case when p_on then v_reason end where id = p.id;
  if p_on then
    update public.laundries set is_open = false where owner_id = p.id;
    update public.riders set is_online = false where id = p.id;
    perform private.close_offers(p.id);
    perform private.notify_link(p.id, null, 'Your account is on hold', v_reason, 'help');
  else
    perform private.notify(p.id, null, 'Your account works again', 'You can use Laundry Express as before.');
  end if;
  perform private.log_admin(case when p_on then 'Put an account on hold' else 'Let an account work again' end, p.full_name || case when p_on then ': ' || v_reason else '' end);
end $$;

-- A code for someone who has no email. They type it on the "Forgot password" page within an hour.
create function public.admin_password_code(p_user uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_name text; v_code text := private.new_code();
begin
  perform private.need_admin();
  select full_name into v_name from public.profiles where id = p_user for update;
  if not found then raise exception 'Account not found'; end if;
  insert into public.account_codes (user_id, kind, code_hash, expires_at) values (p_user, 'password', private.mail_code_hash(p_user, v_code), now() + interval '1 hour');
  perform private.log_admin('Made a new password code', v_name);
  return v_code;
end $$;

-- Stops an order that can't go on. Money that was paid waits for a refund, and the laundry earns nothing from it.
create function public.admin_cancel_order(p_order uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders; t public.trips; v_reason text := left(trim(coalesce(p_reason, '')), 300);
begin
  perform private.need_admin();
  -- Same lock order as answer_offer (trip, then order), so the two can't deadlock.
  select * into t from public.trips where order_id = p_order and status in ('offering', 'accepted', 'collected') for update;
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'Order not found'; end if;
  if o.status in ('delivered', 'cancelled', 'no_rider') then raise exception 'This order is already finished'; end if;
  if v_reason = '' then raise exception 'Write why, so the customer knows'; end if;
  if v_reason !~ '[.!?]$' then v_reason := v_reason || '.'; end if;
  update public.orders set status = 'cancelled', cancel_note = v_reason, paid_at = null where id = o.id;
  update public.trips set status = 'cancelled' where id = t.id;
  update public.trip_offers set answer = 'closed' where trip_id = t.id and answer = 'pending';
  perform private.notify(o.student_id, o.id, 'Order ' || o.order_number || ' was cancelled',
    v_reason || case when o.paid_at is not null then ' We will send your ' || private.money(o.final_price) || ' back.' else '' end);
  if o.placed_at is not null then
    perform private.notify(private.laundry_owner(o.laundry_id), o.id, 'Order ' || o.order_number || ' was cancelled', 'Laundry Express cancelled it: ' || v_reason);
  end if;
  perform private.notify(t.rider_id, null, 'Order ' || o.order_number || ' was cancelled',
    case when t.status = 'collected' then 'You have the clothes. Keep them safe, we will call you.' else 'You can stop this trip.' end);
  perform private.log_admin('Cancelled an order', 'Order ' || o.order_number || ': ' || v_reason);
end $$;

create function public.admin_refunded(p_payment uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare y public.payments; o public.orders;
begin
  perform private.need_admin();
  select * into y from public.payments where id = p_payment for update;
  if not found or not private.refund_due(y) then raise exception 'This payment is not waiting for a refund'; end if;
  update public.payments set refunded_at = now() where id = y.id;
  select * into o from public.orders where id = y.order_id;
  perform private.notify(o.student_id, o.id, 'Your refund was sent', private.money(y.amount) || ' for order ' || o.order_number || ' is on its way back to you.');
  perform private.log_admin('Refunded ' || private.money(y.amount), 'Order ' || o.order_number);
end $$;

create function public.admin_add_payout(p_laundry uuid, p_amount int, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare l public.laundries; v_owed int;
begin
  perform private.need_admin();
  select * into l from public.laundries where id = p_laundry for update;
  if not found then raise exception 'Laundry not found'; end if;
  v_owed := (private.laundry_balance(l.id)->>'owed')::int;
  if coalesce(p_amount, 0) <= 0 then raise exception 'Enter how much you sent'; end if;
  if p_amount > v_owed then raise exception 'You owe % %, so you can’t record more than that', l.name, private.money(greatest(v_owed, 0)); end if;
  insert into public.payouts (laundry_id, amount, note, admin_name) values (l.id, p_amount, left(trim(coalesce(p_note, '')), 200), private.this_admin());
  perform private.notify(l.owner_id, null, 'We sent you ' || private.money(p_amount), 'See it in Sales.');
  perform private.log_admin('Paid a laundry ' || private.money(p_amount), l.name);
end $$;

create function public.admin_remove_payout(p_payout uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare x public.payouts;
begin
  perform private.need_admin();
  delete from public.payouts where id = p_payout returning * into x;
  if x.id is null then raise exception 'Payout not found'; end if;
  perform private.log_admin('Removed a payout of ' || private.money(x.amount), (select name from public.laundries where id = x.laundry_id));
end $$;

create function public.admin_problems(p_filter text default 'open', p_search text default '', p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q text := lower(trim(coalesce(p_search, '')));
begin
  perform private.need_admin();
  return (
    with found as (
      select p.id, p.kind, p.message, p.created_at, p.answered_at, p.order_id, o.order_number, u.full_name as name, u.phone, u.role
      from public.problems p join public.profiles u on u.id = p.user_id left join public.orders o on o.id = p.order_id
      where case p_filter when 'open' then p.answered_at is null when 'answered' then p.answered_at is not null else true end
        and (q = '' or strpos(lower(u.full_name), q) > 0 or strpos(lower(p.message), q) > 0 or o.order_number::text = q))
    select jsonb_build_object('total', (select count(*) from found),
      'rows', (select coalesce(jsonb_agg(to_jsonb(x) order by x.answered_at is null desc, x.created_at desc), '[]')
        from (select * from found order by answered_at is null desc, created_at desc limit least(greatest(p_limit, 1), 1000)) x)));
end $$;

create function public.admin_problem(p_problem uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.problems;
begin
  perform private.need_admin();
  select * into p from public.problems where id = p_problem;
  if not found then raise exception 'Report not found'; end if;
  return to_jsonb(p) || jsonb_build_object(
    'person', (select jsonb_build_object('id', u.id, 'name', u.full_name, 'phone', u.phone, 'role', u.role,
        'laundry_id', (select l.id from public.laundries l where l.owner_id = u.id)) from public.profiles u where u.id = p.user_id),
    'order', (select to_jsonb(x) from private.order_list x where x.id = p.order_id),
    -- Only a chat that one of its two people reported can be read.
    'messages', case when p.kind = 'chat' and p.trip_id is not null then (select coalesce(jsonb_agg(jsonb_build_object('name', u.full_name, 'role', u.role, 'body', m.body, 'at', m.created_at) order by m.id), '[]')
      from public.messages m join public.profiles u on u.id = m.sender_id where m.trip_id = p.trip_id) end);
end $$;

create function public.admin_answer_problem(p_problem uuid, p_answer text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.problems; v_answer text := left(trim(coalesce(p_answer, '')), 1000);
begin
  perform private.need_admin();
  select * into p from public.problems where id = p_problem for update;
  if not found then raise exception 'Report not found'; end if;
  if p.answered_at is not null then raise exception 'This report already has an answer'; end if;
  if v_answer = '' then raise exception 'Write an answer first'; end if;
  update public.problems set answer = v_answer, answered_at = now(), answered_by = private.this_admin() where id = p.id;
  perform private.notify_link(p.user_id, null, 'We answered your report', v_answer, 'help');
  perform private.log_admin('Answered a report', (select full_name from public.profiles where id = p.user_id));
end $$;

-- The same as before, plus reports, and refunds now include cancelled orders.
create or replace function public.admin_home() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb := private.read_admin_home(); -- checks the admin's key
begin
  r := jsonb_set(r, '{test_payments}', to_jsonb((select test_payments and not online_payments from public.app_settings))); -- warns only while they work
  r := jsonb_set(r, '{waiting,problems}', to_jsonb((select count(*) from public.problems where answered_at is null)));
  r := jsonb_set(r, '{waiting,refunds}', to_jsonb((select count(*) from public.payments y where private.refund_due(y))));
  r := jsonb_set(r, '{people,students}', to_jsonb((select count(*) from public.profiles where role = 'student' and is_student)));
  return jsonb_set(r, '{people,non_students}', to_jsonb((select count(*) from public.profiles where role = 'student' and not is_student)));
end $$;

alter function public.admin_order(uuid) set schema private;
alter function private.admin_order(uuid) rename to read_admin_order;
create function public.admin_order(p_order uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return private.read_admin_order(p_order) || jsonb_build_object( -- checks the admin's key
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('id', y.id, 'amount', y.amount, 'status', y.status, 'channel', y.channel, 'reference', y.reference,
        'paid_at', y.paid_at, 'created_at', y.created_at, 'refunded_at', y.refunded_at, 'refund_due', private.refund_due(y)) order by y.created_at), '[]') from public.payments y where y.order_id = p_order),
    'rating', (select to_jsonb(x) from public.ratings x where x.order_id = p_order),
    'problems', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'message', p.message, 'answered_at', p.answered_at, 'created_at', p.created_at) order by p.created_at desc), '[]')
      from public.problems p where p.order_id = p_order));
end $$;

alter function public.admin_student(uuid) set schema private;
alter function private.admin_student(uuid) rename to read_admin_student;
create function public.admin_student(p_student uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return private.read_admin_student(p_student) || jsonb_build_object('account', private.account_json(p_student));
end $$;

alter function public.admin_rider(uuid) set schema private;
alter function private.admin_rider(uuid) rename to read_admin_rider;
create function public.admin_rider(p_rider uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return private.read_admin_rider(p_rider) || jsonb_build_object('account', private.account_json(p_rider),
    'rating', (select jsonb_build_object('stars', round(avg(rider_stars), 1), 'count', count(rider_stars)) from public.ratings where rider_id = p_rider));
end $$;

alter function public.admin_laundry(uuid) set schema private;
alter function private.admin_laundry(uuid) rename to read_admin_laundry;
create function public.admin_laundry(p_laundry uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return private.read_admin_laundry(p_laundry) || jsonb_build_object(
    'account', private.account_json(private.laundry_owner(p_laundry)), 'balance', private.laundry_balance(p_laundry), 'rating', private.rating_of(p_laundry),
    'ratings', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]') from (
      select r.order_id, o.order_number, r.laundry_stars, r.rider_stars, r.comment, r.created_at
      from public.ratings r join public.orders o on o.id = r.order_id where r.laundry_id = p_laundry order by r.created_at desc limit 20) x));
end $$;

alter function public.admin_money() set schema private;
alter function private.admin_money() rename to read_admin_money;
create function public.admin_money() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return private.read_admin_money() || jsonb_build_object(
    'balances', (select coalesce(jsonb_agg(x.b || jsonb_build_object('laundry_id', x.id, 'laundry', x.name, 'payout_channel', x.payout_channel, 'payout_provider', x.payout_provider,
        'payout_name', x.payout_name, 'payout_number', x.payout_number) order by (x.b->>'owed')::int desc, x.name), '[]')
      from (select l.id, l.name, private.laundry_balance(l.id) as b, p.payout_channel, p.payout_provider, p.payout_name, p.payout_number
        from public.laundries l left join public.laundry_private p on p.laundry_id = l.id) x where (x.b->>'earned')::int > 0 or (x.b->>'sent')::int > 0),
    'payouts', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]') from (
      select y.id, y.laundry_id, l.name as laundry, y.amount, y.note, y.admin_name, y.created_at from public.payouts y join public.laundries l on l.id = y.laundry_id
      order by y.created_at desc limit 50) x),
    'payments', (select coalesce(jsonb_agg(to_jsonb(x) order by x.refund_due desc, x.created_at desc), '[]') from (
      select y.id, y.amount, y.status, y.channel, y.reference, y.paid_at, y.created_at, y.refunded_at, private.refund_due(y) as refund_due,
        o.id as order_id, o.order_number, s.full_name as student, s.phone as student_phone
      from public.payments y join public.orders o on o.id = y.order_id left join public.profiles s on s.id = o.student_id
      order by private.refund_due(y) desc, y.created_at desc limit 100) x));
end $$;

-- The same as before, plus how people reach the founders.
alter function public.admin_save_settings(jsonb) set schema private;
alter function private.admin_save_settings(jsonb) rename to save_admin_settings;
create function public.admin_save_settings(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.app_settings; v_phone text; v_whatsapp text; v_email text;
begin
  perform private.save_admin_settings(p); -- checks the admin's key
  select * into s from public.app_settings for update;
  v_phone := private.phone_key(coalesce(p->>'support_phone', s.support_phone));
  v_whatsapp := private.phone_key(coalesce(p->>'support_whatsapp', s.support_whatsapp));
  v_email := lower(trim(coalesce(p->>'support_email', s.support_email)));
  if v_phone !~ '^(233[0-9]{9})?$' or v_whatsapp !~ '^(233[0-9]{9})?$' then raise exception 'Enter a Ghana phone number, like 020 000 0142'; end if;
  if v_email !~ '^([^@\s]+@[a-z0-9-]+(\.[a-z0-9-]+)+)?$' then raise exception 'Enter an email address, or leave it empty'; end if;
  if (v_phone, v_whatsapp, v_email) is distinct from (s.support_phone, s.support_whatsapp, s.support_email) then
    update public.app_settings set support_phone = v_phone, support_whatsapp = v_whatsapp, support_email = v_email;
    perform private.log_admin('Changed the Help page', concat_ws(', ', nullif(v_phone, ''), nullif(v_whatsapp, ''), nullif(v_email, '')));
  end if;
end $$;

-- ── Who may call what ───────────────────────────────────────────────────────

revoke execute on all functions in schema private from public, anon, authenticated;
-- Only the ones that access rules use.
grant execute on function private.my_laundry, private.can_follow_rider, private.can_see_order_folder, private.can_add_scale_photo,
  private.is_rider_of_mine, private.rider_on_my_order, private.in_chat to authenticated;
grant execute on function private.is_admin to anon, authenticated;

revoke execute on function public.start_recovery_email, public.confirm_recovery_email, public.start_password_reset, public.use_password_code, public.undo_account_code,
  public.change_my_name, public.place_order, public.set_online, public.open_laundry, public.rider_home, public.laundry_sales, public.rate_order, public.laundry_ratings,
  public.open_laundries, public.support_contact, public.report_problem, public.my_problems, public.block_chat, public.get_chat,
  public.admin_hold_account, public.admin_password_code, public.admin_cancel_order, public.admin_refunded, public.admin_add_payout, public.admin_remove_payout,
  public.admin_problems, public.admin_problem, public.admin_answer_problem, public.admin_order, public.admin_student, public.admin_rider, public.admin_laundry,
  public.admin_money, public.admin_save_settings from public, anon, authenticated;
grant execute on function public.start_recovery_email, public.start_password_reset, public.use_password_code, public.undo_account_code to service_role;
grant execute on function public.support_contact to anon, authenticated;
grant execute on function public.confirm_recovery_email, public.change_my_name, public.place_order, public.set_online, public.open_laundry, public.rider_home,
  public.laundry_sales, public.rate_order, public.laundry_ratings, public.open_laundries, public.report_problem, public.my_problems, public.block_chat, public.get_chat to authenticated;
-- The website has no account, so it asks as "anon". Each function still refuses a request without a founder's key.
grant execute on function public.admin_hold_account, public.admin_password_code, public.admin_cancel_order, public.admin_refunded, public.admin_add_payout, public.admin_remove_payout,
  public.admin_problems, public.admin_problem, public.admin_answer_problem, public.admin_order, public.admin_student, public.admin_rider, public.admin_laundry,
  public.admin_money, public.admin_save_settings to anon, authenticated;
