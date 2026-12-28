-- Discounts. A laundry chooses how much it takes off its washing prices, and for how long.
-- Customers see it in the app and get an alert. Pickup and return never change.
-- An order keeps the price it was placed at, so weighing, payment and commission need nothing new.

create table public.discounts (
  id uuid primary key default gen_random_uuid(),
  laundry_id uuid not null references public.laundries on delete cascade,
  percent int not null check (percent between 5 and 70),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null check (ends_at >= starts_at),
  told int not null default 0 -- how many customers got the alert
);
create index on public.discounts (laundry_id, starts_at desc);
alter table public.discounts enable row level security;
revoke all on public.discounts from anon, authenticated; -- only the functions below

alter table public.orders add column discount_percent int not null default 0;
-- App stores only allow offers on someone's phone screen after they said yes.
alter table public.profiles add column offers_on_phone boolean not null default false;
grant update (offers_on_phone) on public.profiles to authenticated;

create function private.less(p_price int, p_percent int) returns int language sql immutable set search_path = '' as $$
  select round(p_price * (100 - p_percent) / 100.0)::int
$$;
create function private.discount_now(p_laundry uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('percent', percent, 'ends_at', ends_at) from public.discounts
  where laundry_id = p_laundry and now() < ends_at order by starts_at desc limit 1
$$;

-- 6:00 pm today, 9:30 am tomorrow, midnight tonight, the end of Wednesday.
create function private.until_words(p_end timestamptz) returns text language sql stable set search_path = '' as $$
  select case when e = date_trunc('day', e) and e::date = today + 1 then 'midnight tonight'
    when e = date_trunc('day', e) then 'the end of ' || to_char(e - interval '1 day', 'FMDay')
    else to_char(e, 'FMHH12:MI am') || case when e::date = today then ' today' else ' tomorrow' end end
  from (select p_end at time zone 'Africa/Accra' as e, (now() at time zone 'Africa/Accra')::date as today) x
$$;

-- ── Ordering ────────────────────────────────────────────────────────────────

-- The same as before, with the discount taken off the washing price.
create or replace function private.make_order(p_laundry uuid, p_items jsonb, p_price_per_kg int, p_transport_fee int, p_package uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s public.app_settings; p public.profiles; l public.laundries; k public.laundry_packages; h public.hostels; v_id uuid; v_off int;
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
  v_off := coalesce((private.discount_now(l.id)->>'percent')::int, 0);
  if private.less(coalesce(k.price_per_kg, l.price_per_kg), v_off) is distinct from p_price_per_kg or l.transport_fee is distinct from p_transport_fee then
    raise exception 'This laundry has just changed its price. Please look again';
  end if;
  if exists (select 1 from public.orders where student_id = p.id and status = 'requested') then
    raise exception 'You already have a request waiting for a rider';
  end if;

  perform private.check_items(p_items);
  insert into public.orders (student_id, laundry_id, hostel_id, room, price_per_kg, weight_limit_percent,
      package_name, package_id, wash_minutes, transport_fee, commission_percent, commission_on_transport, discount_percent)
    values (p.id, l.id, h.id, p.room, p_price_per_kg, s.weight_limit_percent,
      coalesce(k.name, 'Wash and fold'), k.id, coalesce(k.wash_minutes, l.wash_minutes), l.transport_fee,
      s.commission_percent, s.commission_on_transport, v_off) returning id into v_id;
  insert into public.order_items (order_id, item_id, quantity, ordered_quantity, estimated_kg)
    select v_id, c.id, i.quantity, i.quantity, c.estimated_kg
    from jsonb_to_recordset(p_items) i(item_id int, quantity int) join public.clothing_items c on c.id = i.item_id;
  perform private.set_estimate(v_id);
  perform private.offer_trip(v_id, 'pickup');
  return v_id;
end $$;

drop function public.open_laundries();
create function public.open_laundries()
returns table (id uuid, name text, price_per_kg int, full_price_per_kg int, wash_minutes int, transport_fee int, riders_online int,
  lat double precision, lng double precision, address text, gps_address text, opens_at time, closes_at time, open_days int[],
  photos jsonb, packages jsonb, rating jsonb, discount jsonb)
language sql stable security definer set search_path = '' as $$
  select l.id, l.name, private.less(l.price_per_kg, d.off), l.price_per_kg, l.wash_minutes, l.transport_fee,
    (select count(*)::int from public.riders r where r.laundry_id = l.id and r.is_online), l.lat, l.lng,
    l.address, l.gps_address, l.opens_at, l.closes_at, l.open_days,
    (select coalesce(jsonb_agg(f.photo order by f.id), '[]') from public.laundry_photos f where f.laundry_id = l.id),
    (select coalesce(jsonb_agg(to_jsonb(k) - 'laundry_id' - 'created_at'
        || jsonb_build_object('price_per_kg', private.less(k.price_per_kg, d.off), 'full_price_per_kg', k.price_per_kg) order by k.created_at), '[]')
      from public.laundry_packages k where k.laundry_id = l.id),
    private.rating_of(l.id), d.now
  from public.laundries l cross join lateral (select x.now, coalesce((x.now->>'percent')::int, 0) as off from (select private.discount_now(l.id) as now) x) d
  where l.is_open and l.status = 'active' and auth.uid() is not null
  order by 7 desc, 3, l.name
$$;

-- ── The laundry's side ──────────────────────────────────────────────────────

alter function public.laundry_home() set schema private;
alter function private.laundry_home() rename to read_laundry_home;
create function public.laundry_home() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb := private.read_laundry_home(); v uuid := (r#>>'{laundry,id}')::uuid;
begin
  return r || jsonb_build_object('discount', (select jsonb_build_object('percent', d.percent, 'starts_at', d.starts_at, 'ends_at', d.ends_at, 'told', d.told,
      'orders', (select count(*) from public.orders o where o.laundry_id = v and o.discount_percent > 0 and o.placed_at is not null and o.created_at >= d.starts_at))
    from public.discounts d where d.laundry_id = v and now() < d.ends_at order by d.starts_at desc limit 1));
end $$;

-- Tells every customer who could order from this laundry. Returns how many.
create function private.tell_about_discount(p_discount uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare d public.discounts; l public.laundries; v_title text; v_text text; v_count int; v_batch jsonb;
begin
  select * into d from public.discounts where id = p_discount;
  select * into l from public.laundries where id = d.laundry_id;
  v_title := l.name || ' is offering a ' || d.percent || '% discount today';
  v_text := 'Washing costs less until ' || private.until_words(d.ends_at) || '. Tap to see it.';
  insert into public.notifications (user_id, title, message, link)
    select p.id, v_title, v_text, 'offer/' || d.id
    from public.profiles p join public.hostels h on h.id = p.hostel_id
    where p.role = 'student' and p.on_hold_at is null
      and (not h.is_private or private.km_between(h.lat, h.lng, l.lat, l.lng) <= (select max_pickup_km from public.app_settings));
  get diagnostics v_count = row_count;
  begin
    -- Expo takes up to 100 alerts at once.
    for v_batch in
      select jsonb_agg(jsonb_build_object('to', x.push_token, 'title', v_title, 'body', v_text, 'sound', 'default', 'channelId', 'offers',
        'data', jsonb_build_object('link', 'offer/' || d.id)))
      from (select p.push_token, (row_number() over (order by p.id) - 1) / 100 as batch
        from public.notifications n join public.profiles p on p.id = n.user_id
        where n.link = 'offer/' || d.id and p.offers_on_phone and p.push_token is not null) x
      group by x.batch
    loop
      perform net.http_post(url := 'https://exp.host/--/api/v2/push/send', headers := '{"Content-Type": "application/json"}'::jsonb, body := v_batch);
    end loop;
  exception when others then
    raise warning 'push failed: %', sqlerrm; -- the discount still starts
  end;
  return v_count;
end $$;

-- p_hours: that many hours from now. p_days: 1 is until midnight tonight, 2 is until midnight tomorrow, and so on.
create function public.start_discount(p_percent int, p_hours int default null, p_days int default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.need_laundry(); l public.laundries; v_day date := (now() at time zone 'Africa/Accra')::date; v_end timestamptz; v_id uuid;
begin
  perform private.not_on_hold();
  select * into l from public.laundries where id = v for update;
  if l.status <> 'active' or not l.is_open then raise exception 'Open your laundry first, so customers can order'; end if;
  if p_percent is null or p_percent not between 5 and 70 then raise exception 'Choose a discount between 5%% and 70%%'; end if;
  if private.discount_now(v) is not null then raise exception 'You already have a discount. Stop it first'; end if;
  if (p_hours is null) = (p_days is null) or p_hours not between 1 and 24 or p_days not between 1 and 7 then raise exception 'Choose how long it lasts, up to 7 days'; end if;
  v_end := coalesce(now() + make_interval(hours => p_hours), (v_day + p_days)::timestamp at time zone 'Africa/Accra');
  if v_end < now() + interval '30 minutes' then raise exception 'Today is almost over. Choose a longer time'; end if;
  insert into public.discounts (laundry_id, percent, ends_at) values (v, p_percent, v_end) returning id into v_id;
  -- Customers get one alert a day from each laundry, even if it stops and starts again.
  if not exists (select 1 from public.discounts where laundry_id = v and told > 0 and starts_at >= v_day::timestamp at time zone 'Africa/Accra') then
    update public.discounts set told = private.tell_about_discount(v_id) where id = v_id;
  end if;
  update public.laundries set is_open = is_open where id = v; -- open apps load the new prices
end $$;

create function public.stop_discount() returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.need_laundry(); v_id uuid;
begin
  perform 1 from public.laundries where id = v for update;
  update public.discounts set ends_at = now() where laundry_id = v and now() < ends_at returning id into v_id;
  if v_id is null then raise exception 'You have no discount now'; end if;
  delete from public.notifications where link = 'offer/' || v_id;
  update public.laundries set is_open = is_open where id = v;
end $$;

-- An alert about a discount that is over only disappoints, so it goes too.
create function private.end_offers() returns void language sql security definer set search_path = '' as $$
  delete from public.notifications n using public.discounts d
  where n.link = 'offer/' || d.id and d.ends_at <= now() and d.ends_at > now() - interval '2 days'
$$;
select cron.schedule('end-offers', '*/5 * * * *', 'select private.end_offers()');

-- Discount alerts go out together above, so the one-by-one sender leaves them alone.
create or replace function private.send_push() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_token text;
begin
  if new.link like 'offer/%' then return null; end if;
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

-- ── The admin website ───────────────────────────────────────────────────────

alter function public.admin_laundry(uuid) set schema private;
alter function private.admin_laundry(uuid) rename to read_admin_laundry_2;
create function public.admin_laundry(p_laundry uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return private.read_admin_laundry_2(p_laundry) || jsonb_build_object( -- checks the admin's key
    'discounts', (select coalesce(jsonb_agg(to_jsonb(x) order by x.starts_at desc), '[]') from (
      select d.id, d.percent, d.starts_at, d.ends_at, d.told, now() < d.ends_at as is_on from public.discounts d
      where d.laundry_id = p_laundry order by d.starts_at desc limit 10) x));
end $$;

-- ── Who may call what ───────────────────────────────────────────────────────

revoke execute on function private.less, private.discount_now, private.until_words, private.tell_about_discount, private.end_offers,
  private.read_laundry_home, private.read_admin_laundry_2 from public, anon, authenticated;
revoke execute on function public.open_laundries, public.laundry_home, public.start_discount, public.stop_discount, public.admin_laundry from public, anon, authenticated;
grant execute on function public.open_laundries, public.laundry_home, public.start_discount, public.stop_discount to authenticated;
grant execute on function public.admin_laundry to anon, authenticated;
