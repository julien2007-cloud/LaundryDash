-- The customer can show the rider where they are while the rider comes to them, and hears when the rider is almost there.

-- One row while a customer shares, and only for that trip. It goes away when the trip moves on.
create table public.customer_places (
  trip_id uuid primary key references public.trips (id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  updated_at timestamptz not null default now()
);
alter table public.customer_places enable row level security;
revoke all on public.customer_places from anon, authenticated;
grant select on public.customer_places to authenticated;
-- Only the rider on that trip. A place older than two minutes is hidden, so the rider never looks in the wrong spot.
create policy "rider coming to them" on public.customer_places for select to authenticated
  using (updated_at > now() - interval '2 minutes'
    and exists (select 1 from public.trips t where t.id = trip_id and t.rider_id = (select auth.uid())));
alter publication supabase_realtime add table public.customer_places;

create function private.forget_customer_place() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.customer_places where trip_id = new.id;
  return null;
end $$;
create trigger forget_customer_place after update of status, rider_id on public.trips
  for each row when (old.status is distinct from new.status or old.rider_id is distinct from new.rider_id)
  execute function private.forget_customer_place();

-- 'ok', 'far' when they are over 1 km from the pickup place, or 'closed' when no rider is coming to them now.
create function public.show_me_to_rider(p_order uuid, p_lat double precision, p_lng double precision) returns text
language plpgsql security definer set search_path = '' as $$
declare v_trip uuid; h public.hostels;
begin
  -- Holds the trip still, so a place can't be saved just after the trip moved on.
  select t.id into v_trip from public.trips t join public.orders o on o.id = t.order_id
    where o.id = p_order and o.student_id = auth.uid()
      and ((t.kind = 'pickup' and t.status = 'accepted') or (t.kind = 'return' and t.status = 'collected'))
    for share of t;
  if v_trip is null then return 'closed'; end if;
  select x.* into h from public.hostels x join public.orders o on o.hostel_id = x.id where o.id = p_order;
  if private.km_between(h.lat, h.lng, p_lat, p_lng) > 1 then
    delete from public.customer_places where trip_id = v_trip;
    return 'far';
  end if;
  insert into public.customer_places (trip_id, lat, lng) values (v_trip, p_lat, p_lng)
    on conflict (trip_id) do update set lat = excluded.lat, lng = excluded.lng, updated_at = now();
  return 'ok';
end $$;

create function public.hide_me_from_rider(p_order uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.customer_places c using public.trips t, public.orders o
    where t.id = c.trip_id and o.id = t.order_id and o.id = p_order and o.student_id = auth.uid()
$$;

-- When we told the customer that the rider is almost there. Once for each trip.
alter table public.trips add column near_told_at timestamptz;

-- The same as before, and it tells the customer when the rider is 3 minutes away or less.
create or replace function public.report_location(p_lat double precision, p_lng double precision, p_minutes jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v jsonb := '{}'; x record;
begin
  if private.active_trips(auth.uid()) = 0 then return; end if;
  if jsonb_typeof(p_minutes) = 'object' then
    -- Only this rider's own live trips and the laundry, and only sensible times.
    select coalesce(jsonb_object_agg(e.key, round(e.value::text::numeric)), '{}') into v from jsonb_each(p_minutes) e
      where (e.key = 'laundry' or exists (select 1 from public.trips t where t.id::text = e.key and t.rider_id = auth.uid() and t.status in ('accepted', 'collected')))
        and case when jsonb_typeof(e.value) = 'number' then e.value::text::numeric between 0 and 600 else false end;
  end if;
  insert into public.rider_locations (rider_id, lat, lng, arrivals) values (auth.uid(), p_lat, p_lng, v)
    on conflict (rider_id) do update set lat = excluded.lat, lng = excluded.lng, arrivals = excluded.arrivals, updated_at = now();

  -- Not in the first minute, when the customer has only just heard that the rider set off.
  for x in
    update public.trips t set near_told_at = now() from public.orders o
      where o.id = t.order_id and t.rider_id = auth.uid() and t.near_told_at is null
        and ((t.kind = 'pickup' and t.status = 'accepted' and t.arrived_at is null and t.accepted_at < now() - interval '1 minute')
          or (t.kind = 'return' and t.status = 'collected' and t.collected_at < now() - interval '1 minute'))
        and (v->>t.id::text)::numeric <= 3
      returning o.student_id, o.id, t.kind
  loop
    if x.kind = 'pickup' then
      perform private.notify(x.student_id, x.id, 'Your rider is almost there', 'Get your clothes ready and meet them at the entrance.');
    else
      perform private.notify(x.student_id, x.id, 'Your clean clothes are almost there', 'Meet your rider at the entrance.');
    end if;
  end loop;
end $$;

-- The same as before, and it says how old the place is, so a phone with a wrong clock still shows the rider.
create or replace function public.rider_on_map(p_order uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('lat', g.lat, 'lng', g.lng, 'updated_at', g.updated_at, 'vehicle', r.vehicle, 'minutes', g.arrivals->t.id::text,
    'seconds_ago', greatest(0, round(extract(epoch from now() - g.updated_at))),
    'other_stop_first', exists (select 1 from jsonb_each(g.arrivals) e where e.key <> t.id::text and e.value::text::numeric < (g.arrivals->>t.id::text)::numeric))
  from public.trips t join public.orders o on o.id = t.order_id join public.riders r on r.id = t.rider_id join public.rider_locations g on g.rider_id = r.id
  where o.id = p_order and o.student_id = (select auth.uid()) and g.updated_at >= t.accepted_at
    and ((t.kind = 'pickup' and t.status = 'accepted') or (t.kind = 'return' and t.status = 'collected'))
$$;

revoke execute on function private.forget_customer_place from public, anon, authenticated;
revoke execute on function public.show_me_to_rider, public.hide_me_from_rider from public, anon;
grant execute on function public.show_me_to_rider, public.hide_me_from_rider to authenticated;
