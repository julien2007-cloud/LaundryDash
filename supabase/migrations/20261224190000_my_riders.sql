-- Laundries manage their own riders: invite with a code, pause, move an order, remove.

-- A removed rider keeps the account and past trips, but has no laundry.
alter table public.riders
  alter column laundry_id drop not null,
  -- Paused riders get no new orders. They finish the ones they have.
  add column is_paused boolean not null default false,
  add column joined_at timestamptz not null default now(),
  add constraint only_working_is_online check (not is_online or (laundry_id is not null and not is_paused));

-- A phone number is not proof of who someone is, so joining also needs the code the laundry hands over.
create table public.rider_invites (
  id uuid primary key default gen_random_uuid(),
  laundry_id uuid not null references public.laundries on delete cascade,
  phone text not null,
  name text not null,
  code text not null,
  wrong_tries int not null default 0,
  expires_at timestamptz not null default now() + interval '7 days',
  created_at timestamptz not null default now(),
  unique (laundry_id, phone)
);
create index on public.rider_invites (phone);
alter table public.rider_invites enable row level security;
revoke all on public.rider_invites from anon, authenticated; -- read through laundry_riders only

-- The laundry's list follows riders as they go on and offline.
alter publication supabase_realtime add table public.riders;

-- ── Accounts ────────────────────────────────────────────────────────────────

-- A rider signs up without a laundry, then joins one with join_laundry.
create or replace function private.new_user() returns trigger language plpgsql security definer set search_path = '' as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb); v_hostel uuid; v_laundry uuid;
begin
  if m->>'account_type' = 'rider' then
    insert into public.profiles (id, role, full_name, phone)
      values (new.id, 'rider', left(coalesce(m->>'full_name', ''), 100), coalesce(new.phone, ''));
    insert into public.riders (id) values (new.id);
    return new;
  end if;
  if m->>'account_type' = 'laundry' then
    insert into public.profiles (id, role, full_name, phone)
      values (new.id, 'laundry', left(coalesce(m->>'full_name', ''), 100), coalesce(new.phone, ''));
    insert into public.laundries (owner_id, name) values (new.id, left(coalesce(m->>'laundry_name', ''), 60)) returning id into v_laundry;
    insert into public.laundry_private (laundry_id, owner_name) values (v_laundry, left(coalesce(m->>'full_name', ''), 100));
    return new;
  end if;
  select id into v_hostel from public.hostels where id::text = m->>'hostel_id';
  insert into public.profiles (id, full_name, phone, hostel_id, room) values (
    new.id, left(coalesce(m->>'full_name', ''), 100), coalesce(new.phone, ''),
    v_hostel, left(coalesce(m->>'room', ''), 30));
  insert into public.student_verifications (student_id, student_number)
    values (new.id, left(coalesce(m->>'student_number', ''), 40));
  return new;
end $$;

-- The app removes the uploaded files first; files can't be deleted from here.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare v_laundry uuid := private.my_laundry();
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  perform 1 from public.riders where id = auth.uid() for update;
  if private.active_trips(auth.uid()) > 0 or exists (select 1 from public.orders
      where (student_id = auth.uid() or laundry_id = v_laundry) and status not in ('delivered', 'cancelled', 'no_rider')) then
    raise exception 'You can delete your account once your current orders are finished';
  end if;
  perform private.close_offers(auth.uid());
  if v_laundry is not null then
    delete from public.laundry_private where laundry_id = v_laundry;
    delete from public.laundry_documents where laundry_id = v_laundry;
    delete from public.laundry_photos where laundry_id = v_laundry;
    delete from public.rider_invites where laundry_id = v_laundry;
    update public.riders set laundry_id = null, is_online = false where laundry_id = v_laundry;
    update public.laundries set status = 'closed', is_open = false where id = v_laundry;
  end if;
  delete from auth.users where id = auth.uid();
end $$;

-- ── Laundry ─────────────────────────────────────────────────────────────────

-- Loads and locks a rider of the laundry that is asking.
create function private.my_rider(p_rider uuid) returns public.riders
language plpgsql security definer set search_path = '' as $$
declare r public.riders;
begin
  select * into r from public.riders where id = p_rider and laundry_id = private.need_laundry() for update;
  if not found then raise exception 'This is not one of your riders'; end if;
  return r;
end $$;

-- Takes back requests a rider has not answered, as if they had declined.
create function private.close_offers(p_rider uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_trip uuid;
begin
  for v_trip in select t.id from public.trips t join public.trip_offers f on f.trip_id = t.id
    where f.rider_id = p_rider and f.answer = 'pending' and t.status = 'offering' order by t.id for update of t
  loop
    update public.trip_offers set answer = 'closed' where trip_id = v_trip and rider_id = p_rider and answer = 'pending';
    if not exists (select 1 from public.trip_offers where trip_id = v_trip and answer = 'pending') then
      perform private.no_rider(v_trip);
    end if;
  end loop;
end $$;

-- As before, but a trip that was taken from a rider is not offered to them again.
create or replace function private.offer_trip(p_order uuid, p_kind public.trip_kind) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders; s public.app_settings; v_trip uuid; v_count int;
begin
  select * into o from public.orders where id = p_order;
  select * into s from public.app_settings;
  insert into public.trips (order_id, kind) values (p_order, p_kind) returning id into v_trip;
  insert into public.trip_offers (trip_id, rider_id, expires_at)
    select v_trip, r.id, now() + make_interval(secs => s.offer_seconds)
    from public.riders r
    where r.laundry_id = o.laundry_id and r.is_online
      and private.active_trips(r.id) < s.max_trips_per_rider
      and not exists (select 1 from public.trips t where t.order_id = p_order and t.kind = p_kind
        and t.rider_id = r.id and t.status = 'cancelled');
  get diagnostics v_count = row_count;
  if v_count = 0 then perform private.no_rider(v_trip); return; end if;
  perform private.notify(f.rider_id, null,
    case p_kind when 'pickup' then 'New order ' else 'Return trip for order ' end || o.order_number,
    'Open the app to accept or decline.')
  from public.trip_offers f where f.trip_id = v_trip;
end $$;

-- Returns the code to give to the rider. Asking again for the same number makes a new code.
create function public.add_rider(p_name text, p_phone text) returns text
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.need_laundry(); v_phone text := private.phone_key(p_phone); v_code text; p record;
begin
  if length(trim(coalesce(p_name, ''))) < 3 then raise exception 'Enter the rider''s full name'; end if;
  if v_phone is null or v_phone !~ '^233[235]\d{8}$' then raise exception 'Enter a Ghana phone number, like 020 000 0160'; end if;
  select pr.role, r.laundry_id into p from public.profiles pr left join public.riders r on r.id = pr.id where pr.phone = v_phone;
  if p.role <> 'rider' then raise exception 'This number is already used for another kind of account. The rider needs a different number'; end if;
  if p.laundry_id = v then raise exception 'This rider is already on your list'; end if;
  if (select count(*) from public.rider_invites where laundry_id = v and phone <> v_phone) >= 50 then
    raise exception 'You have too many open invites. Cancel some first';
  end if;
  -- Six digits. Five wrong tries end the invite.
  v_code := lpad((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint % 1000000)::text, 6, '0');
  insert into public.rider_invites (laundry_id, phone, name, code) values (v, v_phone, left(trim(p_name), 100), v_code)
    on conflict (laundry_id, phone) do update set name = excluded.name, code = excluded.code,
      wrong_tries = 0, created_at = now(), expires_at = excluded.expires_at;
  return v_code;
end $$;

create function public.cancel_invite(p_invite uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.rider_invites where id = p_invite and laundry_id = private.need_laundry()
$$;

create function public.pause_rider(p_rider uuid, p_paused boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.riders := private.my_rider(p_rider);
begin
  if r.is_paused = p_paused then return; end if;
  update public.riders set is_paused = p_paused, is_online = false where id = r.id;
  if p_paused then perform private.close_offers(r.id); end if;
  perform private.notify(r.id, null, case when p_paused then 'New orders are paused' else 'You can take orders again' end,
    case when p_paused then 'Your laundry paused new orders for you. Finish the ones you have.' else 'Go online in the app when you are ready.' end);
end $$;

-- Gives a trip to the other riders. Only before the rider has the clothes: after that they must finish it.
create function public.move_trip(p_trip uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.need_laundry(); t public.trips; o public.orders;
begin
  select t2.* into t from public.trips t2 join public.orders o2 on o2.id = t2.order_id
    where t2.id = p_trip and o2.laundry_id = v for update of t2;
  if not found then raise exception 'Trip not found'; end if;
  if t.status = 'collected' then raise exception 'The rider already has the clothes, so they must finish this trip'; end if;
  if t.status <> 'accepted' then raise exception 'This trip has already moved on'; end if;
  select * into o from public.orders where id = t.order_id for update;
  if not exists (select 1 from public.riders r where r.laundry_id = v and r.is_online and r.id <> t.rider_id
      and private.active_trips(r.id) < (select max_trips_per_rider from public.app_settings)) then
    raise exception 'None of your other riders is online and free right now';
  end if;
  update public.trips set status = 'cancelled' where id = t.id;
  perform private.notify(t.rider_id, null, 'Order ' || o.order_number || ' moved', 'Your laundry gave this trip to another rider. You can stop.');
  if t.kind = 'pickup' then
    if exists (select 1 from public.orders where student_id = o.student_id and status = 'requested') then
      raise exception 'The student is waiting on another request. Try again in a minute';
    end if;
    -- Back to waiting for a rider. The new rider counts the clothes from the start.
    update public.orders set status = 'requested', placed_at = null, count_sent_at = null, count_confirmed_at = null where id = o.id;
    perform private.notify(o.student_id, o.id, 'Finding you another rider', 'Your laundry is changing the rider for order ' || o.order_number || '.');
  end if;
  perform private.offer_trip(o.id, t.kind);
end $$;

create function public.remove_rider(p_rider uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.riders := private.my_rider(p_rider);
begin
  if private.active_trips(r.id) > 0 then
    raise exception 'This rider still has an order. Wait until it is finished, or give it to another rider';
  end if;
  perform private.close_offers(r.id);
  update public.riders set laundry_id = null, is_online = false, is_paused = false where id = r.id;
  perform private.notify(r.id, null, 'You were removed from your laundry', 'Ask for a new code if this is a mistake.');
end $$;

-- What a laundry sees of each rider. Only work done for this laundry counts.
create function private.rider_json(r public.riders) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'name', p.full_name, 'phone', p.phone,
    'is_online', r.is_online, 'is_paused', r.is_paused, 'joined_at', r.joined_at,
    'trips_today', (select count(*) from public.trips t join public.orders o on o.id = t.order_id
      where t.rider_id = r.id and o.laundry_id = r.laundry_id and t.status = 'done' and t.done_at >= date_trunc('day', now())),
    'trips_week', (select count(*) from public.trips t join public.orders o on o.id = t.order_id
      where t.rider_id = r.id and o.laundry_id = r.laundry_id and t.status = 'done' and t.done_at >= date_trunc('week', now())),
    'current', (select coalesce(jsonb_agg(jsonb_build_object('trip_id', t.id, 'order_id', o.id, 'order_number', o.order_number,
        'kind', t.kind, 'status', t.status, 'hostel', h.name,
        'student', (select s.full_name from public.profiles s where s.id = o.student_id)) order by t.accepted_at), '[]')
      from public.trips t join public.orders o on o.id = t.order_id join public.hostels h on h.id = o.hostel_id
      where t.rider_id = r.id and o.laundry_id = r.laundry_id and t.status in ('accepted', 'collected')))
  from public.profiles p where p.id = r.id
$$;

create function public.laundry_riders() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v uuid := private.need_laundry();
begin
  return jsonb_build_object(
    'riders', (select coalesce(jsonb_agg(private.rider_json(r) order by r.is_online desc, r.is_paused, p.full_name), '[]')
      from public.riders r join public.profiles p on p.id = r.id where r.laundry_id = v),
    'invites', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'phone', i.phone, 'code', i.code,
        'expires_at', i.expires_at, 'usable', i.expires_at > now() and i.wrong_tries < 5) order by i.created_at desc), '[]')
      from public.rider_invites i where i.laundry_id = v));
end $$;

create function public.laundry_rider(p_rider uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v uuid := private.need_laundry(); r public.riders;
begin
  select * into r from public.riders where id = p_rider and laundry_id = v;
  if not found then return null; end if;
  return private.rider_json(r) || jsonb_build_object('recent', (select coalesce(jsonb_agg(x), '[]') from (
    select t.id as trip_id, o.id as order_id, o.order_number, t.kind, t.done_at, h.name as hostel,
      (select s.full_name from public.profiles s where s.id = o.student_id) as student
    from public.trips t join public.orders o on o.id = t.order_id join public.hostels h on h.id = o.hostel_id
    where t.rider_id = r.id and o.laundry_id = v and t.status = 'done' order by t.done_at desc limit 20) x));
end $$;

-- ── Rider ───────────────────────────────────────────────────────────────────

-- Returns 'joined', 'wrong' or 'expired'. It does not raise on a wrong code, so the try is counted.
create function public.join_laundry(p_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare r public.riders; i public.rider_invites; v_phone text;
begin
  select * into r from public.riders where id = auth.uid() for update;
  if not found then raise exception 'Only riders can do this'; end if;
  if r.laundry_id is not null then raise exception 'You already ride for a laundry'; end if;
  select phone into v_phone from public.profiles where id = r.id;
  perform 1 from public.rider_invites where phone = v_phone order by id for update;
  if not exists (select 1 from public.rider_invites where phone = v_phone and expires_at > now() and wrong_tries < 5) then return 'expired'; end if;
  select * into i from public.rider_invites where phone = v_phone and expires_at > now() and wrong_tries < 5
    and code = regexp_replace(coalesce(p_code, ''), '\D', '', 'g') limit 1;
  if not found then
    update public.rider_invites set wrong_tries = wrong_tries + 1 where phone = v_phone;
    return 'wrong';
  end if;
  update public.riders set laundry_id = i.laundry_id, is_paused = false, is_online = false, joined_at = now() where id = r.id;
  -- The rider's own spelling wins over the laundry's.
  update public.profiles set full_name = i.name where id = r.id and full_name = '';
  delete from public.rider_invites where id = i.id;
  perform private.notify(private.laundry_owner(i.laundry_id), null, i.name || ' joined', 'They are on your riders list.');
  return 'joined';
end $$;

create or replace function public.set_online(p_online boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.riders;
begin
  select * into r from public.riders where id = auth.uid() for update;
  if not found then raise exception 'Only riders can do this'; end if;
  if p_online and r.laundry_id is null then raise exception 'Join your laundry first'; end if;
  if p_online and r.is_paused then raise exception 'Your laundry has paused new orders for you'; end if;
  update public.riders set is_online = p_online where id = r.id;
end $$;

-- rider_home keeps its body, with two additions: no laundry yet, and paused.
alter function public.rider_home() set schema private;
alter function private.rider_home() rename to read_rider_home;
create function public.rider_home() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.riders;
begin
  select * into r from public.riders where id = auth.uid();
  if r.id is not null and r.laundry_id is null then return jsonb_build_object('laundry', null); end if;
  return private.read_rider_home() || jsonb_build_object('is_paused', r.is_paused);
end $$;

-- ── For the founders ────────────────────────────────────────────────────────

-- Also takes a rider out of pause, so the row is always valid.
create or replace function public.make_rider(p_phone text, p_laundry text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_laundry uuid;
begin
  select id into strict v_laundry from public.laundries where name = p_laundry and status <> 'closed';
  update public.profiles set role = 'rider' where phone = private.phone_key(p_phone) returning id into v_user;
  if v_user is null then raise exception 'No account uses %', p_phone; end if;
  if private.active_trips(v_user) > 0 then raise exception 'This rider still has an order'; end if;
  delete from public.student_verifications where student_id = v_user;
  insert into public.riders (id, laundry_id) values (v_user, v_laundry)
    on conflict (id) do update set laundry_id = excluded.laundry_id, is_online = false, is_paused = false, joined_at = now();
end $$;

-- ── Who may call what ───────────────────────────────────────────────────────

revoke execute on all functions in schema private from public, anon;
revoke execute on function private.my_rider, private.close_offers, private.rider_json, private.read_rider_home from authenticated;
revoke execute on function public.add_rider, public.cancel_invite, public.pause_rider, public.move_trip, public.remove_rider,
  public.laundry_riders, public.laundry_rider, public.join_laundry, public.rider_home from public, anon;
grant execute on function public.add_rider, public.cancel_invite, public.pause_rider, public.move_trip, public.remove_rider,
  public.laundry_riders, public.laundry_rider, public.join_laundry, public.rider_home to authenticated;
