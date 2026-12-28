-- People who are not students can order too. They show a Ghana Card, and choose a hall or their own address for pickup.
-- In the database they are customers like students: role 'student', with is_student false.

alter table public.profiles add column is_student boolean not null default true;

-- How far from a laundry someone's own address may be. Halls have no limit.
alter table public.app_settings add column max_pickup_km int not null default 10 check (max_pickup_km between 1 and 100);

-- ── Own addresses ───────────────────────────────────────────────────────────

-- An own address is a place like a hall, but only its owner can find it. The rider and the laundry see it on the order.
alter table public.hostels
  add column is_private boolean not null default false,
  -- Points to auth.users, not profiles: a second link to profiles would confuse the app's own "profile and its hall" request.
  add column owner_id uuid references auth.users on delete set null;
create index on public.hostels (owner_id) where is_private;
-- Two people may write the same address. Two halls still can't share a name.
alter table public.hostels drop constraint hostels_name_key;
create unique index one_hall_per_name on public.hostels (name) where not is_private;

drop policy "signed out reads halls to choose" on public.hostels;
drop policy "signed in reads halls" on public.hostels;
create policy "signed out reads halls to choose" on public.hostels for select to anon using (is_active and not is_private);
create policy "signed in reads halls and own address" on public.hostels for select to authenticated
  using (not is_private or owner_id = (select auth.uid()));

-- The app changes a pickup place through save_my_place, so nobody can point their account at someone else's address.
revoke update (hostel_id) on public.profiles from authenticated;

-- Either p_hall, or an address with its place on the map.
create function public.save_my_place(p_hall uuid default null, p_address text default null, p_lat double precision default null, p_lng double precision default null) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.profiles; v_address text := trim(regexp_replace(coalesce(p_address, ''), '\s+', ' ', 'g')); v_place uuid := p_hall;
begin
  select * into p from public.profiles where id = auth.uid() and role = 'student' for update;
  if not found then raise exception 'Only customers choose a pickup place'; end if;
  if p_hall is not null then
    if not exists (select 1 from public.hostels where id = p_hall and is_active and not is_private) then raise exception 'Choose a hall from the list'; end if;
  else
    if p.is_student then raise exception 'Choose your hall'; end if;
    if length(v_address) not between 5 and 120 then raise exception 'Write your address, like 12 Palm Street, East Legon'; end if;
    if p_lat is null or p_lng is null or p_lat not between 4 and 12 or p_lng not between -4 and 2 then raise exception 'Set your place on the map. It must be in Ghana'; end if;
    insert into public.hostels (name, lat, lng, is_private, owner_id) values (v_address, p_lat, p_lng, true, p.id) returning id into v_place;
  end if;
  update public.profiles set hostel_id = v_place where id = p.id;
  -- An address that an order points to stays with that order.
  delete from public.hostels h where h.owner_id = p.id and h.is_private and h.id <> v_place
    and not exists (select 1 from public.orders o where o.hostel_id = h.id);
end $$;

-- When someone deletes their account, their address goes too. Past orders keep only the rough area.
create function private.forget_places() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.hostels set name = 'Address removed', lat = round(lat::numeric, 2), lng = round(lng::numeric, 2), is_active = false
    where owner_id = old.id and is_private;
  return old;
end $$;
create trigger forget_places before delete on auth.users for each row execute function private.forget_places();

create function private.km_between(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision) returns double precision
language sql immutable set search_path = '' as $$
  select 6371 * sqrt(power(radians(lat2 - lat1), 2) + power(radians(lng2 - lng1) * cos(radians((lat1 + lat2) / 2)), 2))
$$;

-- ── Sign-up, ID and orders ──────────────────────────────────────────────────

-- The same as before, plus account_type 'non_student'.
create or replace function private.new_user() returns trigger language plpgsql security definer set search_path = '' as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb); v_hostel uuid; v_laundry uuid; v_student boolean := m->>'account_type' is distinct from 'non_student';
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
  select id into v_hostel from public.hostels where id::text = m->>'hostel_id' and not is_private;
  insert into public.profiles (id, full_name, phone, hostel_id, room, is_student) values (
    new.id, left(coalesce(m->>'full_name', ''), 100), coalesce(new.phone, ''),
    v_hostel, left(coalesce(m->>'room', ''), 30), v_student);
  insert into public.student_verifications (student_id, student_number, id_type)
    values (new.id, left(coalesce(m->>'student_number', ''), 40), case when not v_student or m->>'id_type' = 'ghana_card' then 'ghana_card' else 'student_id' end);
  return new;
end $$;

-- The same as before, but someone who is not a student can only send a Ghana Card.
create or replace function public.submit_student_id(p_front text, p_back text, p_type text default null, p_number text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.student_verifications; v_type text; v_number text;
begin
  select * into v from public.student_verifications where student_id = auth.uid() for update;
  if not found or v.status not in ('incomplete', 'rejected') then raise exception 'Your ID has already been sent'; end if;
  v_type := coalesce(p_type, v.id_type);
  -- A number belongs to its own card, so changing the card needs a new one.
  v_number := left(trim(coalesce(p_number, case when v_type = v.id_type then v.student_number end, '')), 40);
  if v_type not in ('student_id', 'ghana_card') then raise exception 'Choose your student ID or Ghana Card'; end if;
  if v_type = 'student_id' and not (select is_student from public.profiles where id = auth.uid()) then raise exception 'Use your Ghana Card'; end if;
  if v_type = 'ghana_card' and v_number !~ '^GHA-[0-9]{9}-[0-9]$' then raise exception 'Enter your Ghana Card number, like GHA-000000000-0'; end if;
  if v_number = '' and (p_type is not null or p_number is not null) then raise exception 'Enter your student ID number'; end if;
  if (select count(*) from storage.objects where bucket_id = 'student-ids'
      and name in (p_front, p_back) and (storage.foldername(name))[1] = auth.uid()::text) <> 2 then
    raise exception 'Add both photos first';
  end if;
  update public.student_verifications
    set front_photo = p_front, back_photo = p_back, id_type = v_type, student_number = v_number, status = 'pending', note = null, updated_at = now()
    where student_id = auth.uid();
end $$;

-- The same as before, plus the distance check for an own address.
create or replace function public.place_order(p_laundry uuid, p_items jsonb, p_price_per_kg int, p_transport_fee int, p_package uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s public.app_settings; p public.profiles; l public.laundries; k public.laundry_packages; h public.hostels; v_id uuid;
begin
  select * into s from public.app_settings;
  select * into p from public.profiles where id = auth.uid() and role = 'student';
  if not found then raise exception 'Only customers can order'; end if;
  if s.require_verified_student and not exists (select 1 from public.student_verifications
      where student_id = p.id and status = 'approved') then
    raise exception 'We are still checking your ID';
  end if;
  select * into h from public.hostels where id = p.hostel_id;
  if not found then raise exception 'Add your pickup place first'; end if;
  select * into l from public.laundries where id = p_laundry and is_open and status = 'active';
  if not found then raise exception 'This laundry has just closed'; end if;
  if h.is_private and private.km_between(h.lat, h.lng, l.lat, l.lng) > s.max_pickup_km then
    raise exception '% is too far from your address. Choose a laundry within % km', l.name, s.max_pickup_km;
  end if;
  if p_package is not null then
    select * into k from public.laundry_packages where id = p_package and laundry_id = l.id;
    if not found then raise exception 'This laundry no longer offers that package. Please look again'; end if;
  end if;
  if coalesce(k.price_per_kg, l.price_per_kg) is distinct from p_price_per_kg or l.transport_fee is distinct from p_transport_fee then
    raise exception 'This laundry has just changed its price. Please look again';
  end if;
  if exists (select 1 from public.orders where student_id = p.id and status = 'requested') then
    raise exception 'You already have a request waiting for a rider';
  end if;

  perform private.check_items(p_items);
  insert into public.orders (student_id, laundry_id, hostel_id, room, price_per_kg, weight_limit_percent,
      package_name, package_id, wash_minutes, transport_fee, commission_percent, commission_on_transport)
    values (p.id, l.id, h.id, p.room, p_price_per_kg, s.weight_limit_percent,
      coalesce(k.name, 'Wash and fold'), k.id, coalesce(k.wash_minutes, l.wash_minutes), l.transport_fee,
      s.commission_percent, s.commission_on_transport) returning id into v_id;
  insert into public.order_items (order_id, item_id, quantity, ordered_quantity, estimated_kg)
    select v_id, c.id, i.quantity, i.quantity, c.estimated_kg
    from jsonb_to_recordset(p_items) i(item_id int, quantity int) join public.clothing_items c on c.id = i.item_id;
  perform private.set_estimate(v_id);
  perform private.offer_trip(v_id, 'pickup');
  return v_id;
end $$;

-- The same as before, and each request says where it is, because an own address is not in the list of halls.
create or replace function public.rider_home() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.riders; v_home jsonb;
begin
  select * into r from public.riders where id = auth.uid();
  if r.id is not null and r.laundry_id is null then return jsonb_build_object('laundry', null); end if;
  v_home := private.read_rider_home() || jsonb_build_object('is_paused', r.is_paused, 'setup_done', r.setup_done_at is not null, 'vehicle', r.vehicle);
  v_home := jsonb_set(v_home, '{offers}', (
    select coalesce(jsonb_agg(x.offer || jsonb_build_object('place', (
        select jsonb_build_object('lat', h.lat, 'lng', h.lng)
        from public.trip_offers f join public.trips t on t.id = f.trip_id join public.orders o on o.id = t.order_id join public.hostels h on h.id = o.hostel_id
        where f.id = (x.offer->>'id')::uuid)) order by x.n), '[]')
    from jsonb_array_elements(v_home->'offers') with ordinality x(offer, n)));
  return jsonb_set(v_home, '{trips}', (
    select coalesce(jsonb_agg(x.trip || coalesce((
        select jsonb_build_object('picked_up_at', p.collected_at, 'dropped_at', p.done_at)
        from public.trips b join public.trips p on p.order_id = b.order_id and p.kind = 'pickup' and p.status = 'done'
        where b.id = (x.trip->>'id')::uuid and b.kind = 'return'
        order by p.done_at desc limit 1), '{}') order by x.n), '[]')
    from jsonb_array_elements(v_home->'trips') with ordinality x(trip, n)));
end $$;

-- ── The admin website ───────────────────────────────────────────────────────

create or replace function public.admin_halls() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return (select coalesce(jsonb_agg(to_jsonb(h) - 'is_private' - 'owner_id' || jsonb_build_object(
      'students', (select count(*) from public.profiles p where p.hostel_id = h.id),
      'orders', (select count(*) from public.orders o where o.hostel_id = h.id)) order by h.name), '[]') from public.hostels h where not h.is_private);
end $$;

create or replace function public.admin_save_hall(p_id uuid, p_name text, p_lat double precision, p_lng double precision, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text := left(trim(coalesce(p_name, '')), 80);
begin
  perform private.need_admin();
  if v_name = '' then raise exception 'Enter the name of the hall'; end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then raise exception 'Enter where the hall is on the map'; end if;
  if exists (select 1 from public.hostels where lower(name) = lower(v_name) and id is distinct from p_id and not is_private) then raise exception 'There is already a hall called %', v_name; end if;
  if p_id is null then
    insert into public.hostels (name, lat, lng, is_active) values (v_name, p_lat, p_lng, coalesce(p_active, true));
  else
    update public.hostels set name = v_name, lat = p_lat, lng = p_lng, is_active = coalesce(p_active, is_active) where id = p_id and not is_private;
    if not found then raise exception 'Hall not found'; end if;
  end if;
  perform private.log_admin(case when p_id is null then 'Added a hall' else 'Changed a hall' end, v_name || case when p_active then '' else ' (hidden)' end);
end $$;

-- ── Wording ─────────────────────────────────────────────────────────────────

-- Messages that said "the student" now fit everyone who orders. Only the words change, not what the functions do.
do $$
declare f record; v_new text; w text[];
begin
  for f in select p.oid, pg_get_functiondef(p.oid) as body from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' loop
    v_new := f.body;
    foreach w slice 1 in array array[
      ['''The student ', '''The customer '], ['This student ', 'This customer '], ['Write what the student ', 'Write what the customer '],
      ['''Approved a student''', '''Approved a customer'''], ['''Asked a student for', '''Asked a customer for'], ['''Student not found''', '''Customer not found'''],
      ['Bring your clothes to the hall entrance.', 'Bring your clothes out to them.']] loop
      v_new := replace(v_new, w[1], w[2]);
    end loop;
    if v_new <> f.body then execute v_new; end if;
  end loop;
end $$;

-- ── Who may call what ───────────────────────────────────────────────────────

revoke execute on function private.forget_places, private.km_between from public, anon, authenticated;
revoke execute on function public.save_my_place from public, anon;
grant execute on function public.save_my_place to authenticated;
