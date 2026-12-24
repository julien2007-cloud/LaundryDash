-- The admin website: who may use it, what it shows and what it can change.
-- Every function here checks for an admin first, so the website itself is not trusted.

create table public.admins (
  user_id uuid primary key references public.profiles on delete cascade,
  created_at timestamptz not null default now()
);
-- Every change made from the website.
create table public.admin_log (
  id bigint generated always as identity primary key,
  admin_id uuid references public.profiles on delete set null,
  admin_name text not null,
  action text not null,
  about text not null default '',
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
alter table public.admin_log enable row level security;
revoke all on public.admins, public.admin_log from anon, authenticated;

create function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins where user_id = (select auth.uid()))
$$;

create function private.need_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'This account is not an admin'; end if;
end $$;

create function private.log_admin(p_action text, p_about text) returns void
language sql security definer set search_path = '' as $$
  insert into public.admin_log (admin_id, admin_name, action, about)
  select id, full_name, p_action, coalesce(p_about, '') from public.profiles where id = auth.uid()
$$;

create policy "admins see private files" on storage.objects for select to authenticated
  using (bucket_id in ('student-ids', 'scale-photos', 'laundry-documents', 'rider-photos', 'rider-documents')
    and (select private.is_admin()));

-- ── For the founders, run in the Supabase SQL editor ────────────────────────

-- select make_admin('020 000 0150');  -- the number of an account you already use in the app
create function public.make_admin(p_phone text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  select id into v_user from public.profiles where phone = private.phone_key(p_phone);
  if v_user is null then raise exception 'No account uses %', p_phone; end if;
  insert into public.admins (user_id) values (v_user) on conflict do nothing;
end $$;

-- select remove_admin('020 000 0150');
create function public.remove_admin(p_phone text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.admins a using public.profiles p where p.id = a.user_id and p.phone = private.phone_key(p_phone);
  if not found then raise exception 'No admin uses %', p_phone; end if;
end $$;

-- ── Orders ──────────────────────────────────────────────────────────────────

create view private.order_list as
  select o.id, o.order_number, o.status, o.created_at, o.updated_at, o.paid_at, o.delivered_at, o.final_kg, o.final_price,
    o.estimated_low, o.estimated_high, o.student_id, o.laundry_id, s.full_name as student, s.phone as student_phone,
    l.name as laundry, h.name as hall, t.rider_id, r.full_name as rider, t.kind as trip_kind, t.status as trip_status,
    o.status not in ('delivered', 'cancelled', 'no_rider') as is_active,
    -- Nothing has happened for 12 hours, and it is not simply being washed.
    o.status not in ('delivered', 'cancelled', 'no_rider') and o.updated_at < now() - interval '12 hours'
      and (o.wash_ends_at is null or o.wash_ends_at < now()) as is_stuck
  from public.orders o
  join public.laundries l on l.id = o.laundry_id
  join public.hostels h on h.id = o.hostel_id
  left join public.profiles s on s.id = o.student_id
  left join lateral (select x.rider_id, x.kind, x.status from public.trips x where x.order_id = o.id order by x.created_at desc limit 1) t on true
  left join public.profiles r on r.id = t.rider_id;
revoke all on private.order_list from public, anon, authenticated;

create function public.admin_orders(p_filter text default 'all', p_search text default '', p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q text := lower(trim(coalesce(p_search, ''))); v_phone text;
begin
  perform private.need_admin();
  if q ~ '^[0-9 +]{7,}$' then v_phone := private.phone_key(q); end if;
  return (
    with found as (
      select * from private.order_list o
      where case p_filter when 'active' then o.is_active when 'stuck' then o.is_stuck when 'disputed' then o.status = 'disputed'
          when 'delivered' then o.status = 'delivered' when 'cancelled' then o.status in ('cancelled', 'no_rider') else true end
        and (q = '' or o.order_number::text = q or strpos(lower(coalesce(o.student, '')), q) > 0 or strpos(lower(o.laundry), q) > 0
          or strpos(lower(o.hall), q) > 0 or strpos(lower(coalesce(o.rider, '')), q) > 0 or strpos(o.student_phone, v_phone) > 0)
    )
    select jsonb_build_object('total', (select count(*) from found),
      'rows', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]')
        from (select * from found order by created_at desc limit least(greatest(p_limit, 1), 1000)) x)));
end $$;

create function public.admin_order(p_order uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare o public.orders;
begin
  perform private.need_admin();
  select * into o from public.orders where id = p_order;
  if not found then raise exception 'Order not found'; end if;
  return to_jsonb(o) || jsonb_build_object(
    'items', private.items_json(o.id),
    'laundry', (select jsonb_build_object('id', l.id, 'name', l.name, 'phone', l.phone, 'lat', l.lat, 'lng', l.lng) from public.laundries l where l.id = o.laundry_id),
    'hall', (select jsonb_build_object('name', h.name, 'lat', h.lat, 'lng', h.lng) from public.hostels h where h.id = o.hostel_id),
    'student', (select jsonb_build_object('id', p.id, 'name', p.full_name, 'phone', p.phone) from public.profiles p where p.id = o.student_id),
    'weighings', (select coalesce(jsonb_agg(jsonb_build_object('kg', w.kg, 'photo', w.scale_photo, 'attempt', w.attempt, 'at', w.created_at) order by w.attempt), '[]')
      from public.weighings w where w.order_id = o.id),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('amount', y.amount, 'status', y.status, 'channel', y.channel, 'reference', y.reference,
        'paid_at', y.paid_at, 'created_at', y.created_at) order by y.created_at), '[]') from public.payments y where y.order_id = o.id),
    'trips', (select coalesce(jsonb_agg(to_jsonb(t) - 'order_id' - 'updated_at' || jsonb_build_object(
        'rider', (select p.full_name from public.profiles p where p.id = t.rider_id),
        'rider_phone', (select p.phone from public.profiles p where p.id = t.rider_id),
        'place', case when t.status in ('accepted', 'collected') then
          (select jsonb_build_object('lat', g.lat, 'lng', g.lng, 'at', g.updated_at) from public.rider_locations g where g.rider_id = t.rider_id) end,
        'offers', (select coalesce(jsonb_agg(jsonb_build_object('rider', p.full_name, 'answer', f.answer) order by f.created_at, p.full_name), '[]')
          from public.trip_offers f left join public.profiles p on p.id = f.rider_id where f.trip_id = t.id)) order by t.created_at), '[]')
      from public.trips t where t.order_id = o.id));
end $$;

-- After two weighings with no agreement: the weight the student pays for.
create function public.admin_settle(p_order uuid, p_kg numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_kg numeric := round(p_kg, 2);
begin
  perform private.need_admin();
  select * into o from public.orders where id = p_order for update;
  if o.id is null or o.status <> 'disputed' then raise exception 'This order has no open dispute'; end if;
  if v_kg is null or v_kg < 0.1 or v_kg > 100 then raise exception 'Enter a weight between 0.1 and 100 kg'; end if;
  perform private.set_price(o.id, v_kg);
  perform private.notify(private.laundry_owner(o.laundry_id), o.id, 'Order ' || o.order_number || ' is settled', 'Laundry Dash set the weight to ' || v_kg || ' kg.');
  perform private.log_admin('Settled the weight at ' || v_kg || ' kg', 'Order ' || o.order_number);
end $$;

-- ── Overview ────────────────────────────────────────────────────────────────

create function public.admin_home() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_today timestamptz := date_trunc('day', now());
begin
  perform private.need_admin();
  return jsonb_build_object(
    'waiting', jsonb_build_object(
      'laundries', (select count(*) from public.laundries where status = 'pending'),
      'students', (select count(*) from public.student_verifications where status = 'pending'),
      'disputes', (select count(*) from public.orders where status = 'disputed'),
      'stuck', (select count(*) from private.order_list where is_stuck),
      'refunds', (select count(*) from public.payments where status = 'duplicate')),
    'today', (select jsonb_build_object(
        'orders', count(*) filter (where created_at >= v_today),
        'delivered', count(*) filter (where delivered_at >= v_today),
        'active', count(*) filter (where status not in ('delivered', 'cancelled', 'no_rider')),
        'paid', coalesce(sum(final_price) filter (where paid_at >= v_today), 0),
        'commission', coalesce(sum(commission_amount) filter (where paid_at >= v_today), 0)) from public.orders),
    'people', jsonb_build_object(
      'students', (select count(*) from public.profiles where role = 'student'),
      'laundries', (select count(*) from public.laundries where status = 'active'),
      'laundries_open', (select count(*) from public.laundries where is_open),
      'riders', (select count(*) from public.riders where laundry_id is not null),
      'riders_online', (select count(*) from public.riders where is_online)),
    'test_payments', (select test_payments from public.app_settings),
    'days', (select jsonb_agg(jsonb_build_object('day', d::date, 'orders', (select count(*) from public.orders o where o.created_at >= d and o.created_at < d + interval '1 day')) order by d)
      from generate_series(v_today - interval '13 days', v_today, interval '1 day') d),
    'orders', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]')
      from (select * from private.order_list order by created_at desc limit 8) x));
end $$;

-- ── Laundries ───────────────────────────────────────────────────────────────

create function public.admin_laundries() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.status = 'pending' desc, x.status = 'active' desc, x.name), '[]') from (
    select l.id, l.name, l.status, l.is_open, l.address, l.phone, p.owner_name, p.submitted_at, u.phone as sign_in_phone,
      (select count(*) from public.riders r where r.laundry_id = l.id) as riders,
      (select count(*) from public.riders r where r.laundry_id = l.id and r.is_online) as riders_online,
      (select count(*) from public.orders o where o.laundry_id = l.id and o.placed_at is not null) as orders,
      -- Far above the others means the scale, or our item weights, deserve a look.
      (select round(avg(o.final_kg / nullif(o.estimated_kg, 0)) * 100 - 100, 1) from public.orders o where o.laundry_id = l.id and o.final_kg is not null) as percent_above_estimate
    from public.laundries l left join public.laundry_private p on p.laundry_id = l.id left join public.profiles u on u.id = l.owner_id) x);
end $$;

create function public.admin_laundry(p_laundry uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l public.laundries;
begin
  perform private.need_admin();
  select * into l from public.laundries where id = p_laundry;
  if not found then raise exception 'Laundry not found'; end if;
  return jsonb_build_object(
    'laundry', to_jsonb(l),
    'private', (select to_jsonb(p) - 'laundry_id' from public.laundry_private p where p.laundry_id = l.id),
    'sign_in_phone', (select phone from public.profiles where id = l.owner_id),
    'missing', to_jsonb(private.laundry_missing(l.id)),
    'required_documents', (select to_jsonb(required_documents) from public.app_settings),
    'documents', (select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'file', file, 'file_name', file_name, 'at', created_at) order by kind), '[]')
      from public.laundry_documents where laundry_id = l.id),
    'photos', (select coalesce(jsonb_agg(photo order by id), '[]') from public.laundry_photos where laundry_id = l.id),
    'packages', (select coalesce(jsonb_agg(jsonb_build_object('name', k.name, 'price_per_kg', k.price_per_kg, 'wash_minutes', k.wash_minutes) order by k.created_at), '[]')
      from public.laundry_packages k where k.laundry_id = l.id),
    'riders', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', p.full_name, 'phone', p.phone, 'is_online', r.is_online, 'is_paused', r.is_paused) order by p.full_name), '[]')
      from public.riders r join public.profiles p on p.id = r.id where r.laundry_id = l.id),
    'money', (select jsonb_build_object('paid_orders', count(*), 'students_paid', coalesce(sum(final_price), 0),
        'commission', coalesce(sum(commission_amount), 0), 'laundry_gets', coalesce(sum(laundry_amount), 0))
      from public.orders where laundry_id = l.id and paid_at is not null),
    'orders', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]')
      from (select * from private.order_list where laundry_id = l.id order by created_at desc limit 20) x));
end $$;

-- p_submitted_at is the time on the page the admin is looking at. If the laundry sent its papers again since, look again.
create function public.admin_review_laundry(p_laundry uuid, p_approve boolean, p_note text, p_submitted_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.laundries; v_note text := left(trim(coalesce(p_note, '')), 500);
begin
  perform private.need_admin();
  select * into l from public.laundries where id = p_laundry for update;
  if not found then raise exception 'Laundry not found'; end if;
  if (select submitted_at from public.laundry_private where laundry_id = l.id) is distinct from p_submitted_at then
    raise exception 'This laundry has sent its papers again. Reload the page and look at the new ones';
  end if;
  if p_approve then
    if l.status not in ('pending', 'rejected') then raise exception 'This laundry is not waiting for approval'; end if;
    if l.status = 'rejected' and cardinality(private.laundry_missing(l.id)) > 0 then raise exception 'This laundry has not finished its setup'; end if;
    update public.laundries set status = 'active' where id = l.id;
    update public.laundry_private set note = null, reviewed_at = now() where laundry_id = l.id;
    perform private.notify(l.owner_id, null, 'Your laundry is approved', 'Open the app and switch to open to take orders.');
    perform private.log_admin('Approved a laundry', l.name);
  else
    if l.status not in ('pending', 'active') then raise exception 'This laundry is not waiting for approval'; end if;
    if v_note = '' then raise exception 'Write what the laundry should change'; end if;
    update public.laundries set status = 'rejected', is_open = false where id = l.id;
    update public.laundry_private set note = v_note, reviewed_at = now() where laundry_id = l.id;
    perform private.notify(l.owner_id, null, 'Your laundry needs a change', v_note);
    perform private.log_admin(case when l.status = 'active' then 'Closed a laundry until it changes something' else 'Asked a laundry for a change' end, l.name || ': ' || v_note);
  end if;
end $$;

-- ── Students ────────────────────────────────────────────────────────────────

create function public.admin_students(p_filter text default 'all', p_search text default '', p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q text := lower(trim(coalesce(p_search, ''))); v_phone text;
begin
  perform private.need_admin();
  if q ~ '^[0-9 +]{7,}$' then v_phone := private.phone_key(q); end if;
  return (
    with found as (
      select p.id, p.full_name as name, p.phone, p.created_at, h.name as hall, v.student_number, coalesce(v.status, 'incomplete') as status, v.updated_at,
        (select count(*) from public.orders o where o.student_id = p.id) as orders
      from public.profiles p left join public.student_verifications v on v.student_id = p.id left join public.hostels h on h.id = p.hostel_id
      where p.role = 'student' and (p_filter = 'all' or coalesce(v.status, 'incomplete')::text = p_filter)
        and (q = '' or strpos(lower(p.full_name), q) > 0 or strpos(lower(coalesce(v.student_number, '')), q) > 0
          or strpos(lower(coalesce(h.name, '')), q) > 0 or strpos(p.phone, v_phone) > 0)
    )
    select jsonb_build_object('total', (select count(*) from found),
      'rows', (select coalesce(jsonb_agg(to_jsonb(x) order by x.status = 'pending' desc, x.created_at desc), '[]')
        from (select * from found order by status = 'pending' desc, created_at desc limit least(greatest(p_limit, 1), 1000)) x)));
end $$;

create function public.admin_student(p_student uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.profiles;
begin
  perform private.need_admin();
  select * into p from public.profiles where id = p_student and role = 'student';
  if not found then raise exception 'Student not found'; end if;
  return jsonb_build_object('id', p.id, 'name', p.full_name, 'phone', p.phone, 'created_at', p.created_at,
    'hall', (select name from public.hostels where id = p.hostel_id),
    'verification', (select to_jsonb(v) - 'student_id' from public.student_verifications v where v.student_id = p.id),
    'orders', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]')
      from (select * from private.order_list where student_id = p.id order by created_at desc limit 20) x));
end $$;

create function public.admin_review_student(p_student uuid, p_approve boolean, p_note text, p_updated_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.student_verifications; v_note text := left(trim(coalesce(p_note, '')), 500); v_name text;
begin
  perform private.need_admin();
  select * into v from public.student_verifications where student_id = p_student for update;
  if not found or v.status <> 'pending' then raise exception 'This student is not waiting for a check'; end if;
  if v.updated_at is distinct from p_updated_at then raise exception 'This student has sent new photos. Reload the page and look at them'; end if;
  if not p_approve and v_note = '' then raise exception 'Write what the student should change'; end if;
  select full_name into v_name from public.profiles where id = p_student;
  update public.student_verifications set status = case when p_approve then 'approved' else 'rejected' end::public.verification_status,
    note = case when p_approve then null else v_note end, updated_at = now() where student_id = p_student;
  if p_approve then
    perform private.notify(p_student, null, 'You are verified', 'You can now order laundry.');
    perform private.log_admin('Approved a student', v_name);
  else
    perform private.notify(p_student, null, 'Your student ID needs a change', v_note);
    perform private.log_admin('Asked a student for a change', v_name || ': ' || v_note);
  end if;
end $$;

-- ── Riders ──────────────────────────────────────────────────────────────────

create function public.admin_riders() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.is_online desc, x.name), '[]') from (
    select r.id, p.full_name as name, p.phone, l.name as laundry, r.is_online, r.is_paused, r.setup_done_at is not null as setup_done, r.vehicle,
      private.active_trips(r.id) as current_trips,
      (select count(*) from public.trips t where t.rider_id = r.id and t.status = 'done') as trips_done,
      (select count(*) from public.trips t where t.rider_id = r.id and t.status = 'done' and t.done_at >= date_trunc('day', now())) as trips_today
    from public.riders r join public.profiles p on p.id = r.id left join public.laundries l on l.id = r.laundry_id) x);
end $$;

create function public.admin_rider(p_rider uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.riders;
begin
  perform private.need_admin();
  select * into r from public.riders where id = p_rider;
  if not found then raise exception 'Rider not found'; end if;
  return to_jsonb(r) || (select jsonb_build_object('name', p.full_name, 'phone', p.phone, 'created_at', p.created_at) from public.profiles p where p.id = r.id)
    || jsonb_build_object(
    'laundry', (select jsonb_build_object('id', l.id, 'name', l.name) from public.laundries l where l.id = r.laundry_id),
    'details', (select to_jsonb(d) - 'rider_id' from public.rider_private d where d.rider_id = r.id),
    'place', (select jsonb_build_object('lat', g.lat, 'lng', g.lng, 'at', g.updated_at) from public.rider_locations g where g.rider_id = r.id),
    'trips', (select coalesce(jsonb_agg(to_jsonb(x) order by x.accepted_at desc), '[]') from (
      select t.id, t.kind, t.status, t.accepted_at, t.done_at, o.id as order_id, o.order_number, h.name as hall
      from public.trips t join public.orders o on o.id = t.order_id join public.hostels h on h.id = o.hostel_id
      where t.rider_id = r.id order by t.accepted_at desc limit 30) x));
end $$;

-- ── Money ───────────────────────────────────────────────────────────────────

create function public.admin_money() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return jsonb_build_object(
    'months', (select coalesce(jsonb_agg(to_jsonb(x) order by x.month desc, x.laundry), '[]') from (
      select l.id as laundry_id, l.name as laundry, date_trunc('month', o.paid_at)::date as month, count(*) as paid_orders,
        sum(o.final_price) as students_paid, sum(o.commission_amount) as commission, sum(o.laundry_amount) as laundry_gets,
        p.payout_channel, p.payout_provider, p.payout_name, p.payout_number
      from public.orders o join public.laundries l on l.id = o.laundry_id left join public.laundry_private p on p.laundry_id = l.id
      where o.paid_at is not null group by l.id, l.name, date_trunc('month', o.paid_at), p.laundry_id) x),
    'payments', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]') from (
      select y.id, y.amount, y.status, y.channel, y.reference, y.paid_at, y.created_at, o.id as order_id, o.order_number, s.full_name as student
      from public.payments y join public.orders o on o.id = y.order_id left join public.profiles s on s.id = o.student_id
      order by y.status = 'duplicate' desc, y.created_at desc limit 100) x));
end $$;

-- ── Halls, item weights and rules ───────────────────────────────────────────

create function public.admin_halls() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return (select coalesce(jsonb_agg(to_jsonb(h) || jsonb_build_object(
      'students', (select count(*) from public.profiles p where p.hostel_id = h.id),
      'orders', (select count(*) from public.orders o where o.hostel_id = h.id)) order by h.name), '[]') from public.hostels h);
end $$;

-- A new hall when p_id is null. Halls are hidden, never deleted, because old orders point to them.
create function public.admin_save_hall(p_id uuid, p_name text, p_lat double precision, p_lng double precision, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text := left(trim(coalesce(p_name, '')), 80);
begin
  perform private.need_admin();
  if v_name = '' then raise exception 'Enter the name of the hall'; end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then raise exception 'Enter where the hall is on the map'; end if;
  if exists (select 1 from public.hostels where lower(name) = lower(v_name) and id is distinct from p_id) then raise exception 'There is already a hall called %', v_name; end if;
  if p_id is null then
    insert into public.hostels (name, lat, lng, is_active) values (v_name, p_lat, p_lng, coalesce(p_active, true));
  else
    update public.hostels set name = v_name, lat = p_lat, lng = p_lng, is_active = coalesce(p_active, is_active) where id = p_id;
    if not found then raise exception 'Hall not found'; end if;
  end if;
  perform private.log_admin(case when p_id is null then 'Added a hall' else 'Changed a hall' end, v_name || case when p_active then '' else ' (hidden)' end);
end $$;

create function public.admin_settings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return jsonb_build_object(
    'settings', (select to_jsonb(s) - 'id' from public.app_settings s),
    'items', (select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'category', c.name, 'estimated_kg', i.estimated_kg) order by c.sort_order, i.id)
      from public.clothing_items i join public.clothing_categories c on c.id = i.category_id where i.is_active),
    'admins', (select coalesce(jsonb_agg(jsonb_build_object('name', p.full_name, 'phone', p.phone) order by a.created_at), '[]')
      from public.admins a join public.profiles p on p.id = a.user_id));
end $$;

-- Only the keys that are sent change. New orders use them from then on.
create function public.admin_save_settings(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old jsonb; v_changes text;
begin
  perform private.need_admin();
  select to_jsonb(s) into v_old from public.app_settings s where s.id for update;
  update public.app_settings s set
    weight_limit_percent = coalesce((p->>'weight_limit_percent')::int, s.weight_limit_percent),
    commission_percent = coalesce((p->>'commission_percent')::numeric, s.commission_percent),
    commission_on_transport = coalesce((p->>'commission_on_transport')::boolean, s.commission_on_transport),
    offer_seconds = coalesce((p->>'offer_seconds')::int, s.offer_seconds),
    max_trips_per_rider = coalesce((p->>'max_trips_per_rider')::int, s.max_trips_per_rider),
    require_verified_student = coalesce((p->>'require_verified_student')::boolean, s.require_verified_student),
    require_approved_laundry = coalesce((p->>'require_approved_laundry')::boolean, s.require_approved_laundry),
    require_courier_licence = coalesce((p->>'require_courier_licence')::boolean, s.require_courier_licence),
    test_payments = coalesce((p->>'test_payments')::boolean, s.test_payments)
    where s.id;
  select string_agg(n.key || ': ' || (v_old->>n.key) || ' to ' || n.value, ', ' order by n.key) into v_changes
    from public.app_settings s, jsonb_each_text(to_jsonb(s)) n where s.id and n.value is distinct from v_old->>n.key;
  if v_changes is not null then perform private.log_admin('Changed the rules', v_changes); end if;
end $$;

create function public.admin_save_item(p_item int, p_kg numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.clothing_items;
begin
  perform private.need_admin();
  select * into i from public.clothing_items where id = p_item for update;
  if not found then raise exception 'Item not found'; end if;
  if p_kg is null or p_kg < 0.01 or p_kg > 20 then raise exception 'Enter a weight between 0.01 and 20 kg'; end if;
  update public.clothing_items set estimated_kg = round(p_kg, 3) where id = i.id;
  perform private.log_admin('Changed an item weight', i.name || ': ' || i.estimated_kg || ' to ' || round(p_kg, 3) || ' kg');
end $$;

create function public.admin_history() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.id desc), '[]')
    from (select id, admin_name, action, about, created_at from public.admin_log order by id desc limit 300) x);
end $$;

-- ── Who may call what ───────────────────────────────────────────────────────

revoke execute on all functions in schema private from public, anon;
revoke execute on function private.need_admin, private.log_admin from authenticated;
grant execute on function private.is_admin to authenticated; -- used by the storage rule
revoke execute on function public.make_admin, public.remove_admin from public, anon, authenticated;
revoke execute on function public.admin_home, public.admin_orders, public.admin_order, public.admin_settle, public.admin_laundries, public.admin_laundry,
  public.admin_review_laundry, public.admin_students, public.admin_student, public.admin_review_student, public.admin_riders, public.admin_rider,
  public.admin_money, public.admin_halls, public.admin_save_hall, public.admin_settings, public.admin_save_settings, public.admin_save_item,
  public.admin_history from public, anon;
grant execute on function public.admin_home, public.admin_orders, public.admin_order, public.admin_settle, public.admin_laundries, public.admin_laundry,
  public.admin_review_laundry, public.admin_students, public.admin_student, public.admin_review_student, public.admin_riders, public.admin_rider,
  public.admin_money, public.admin_halls, public.admin_save_hall, public.admin_settings, public.admin_save_settings, public.admin_save_item,
  public.admin_history to authenticated;
