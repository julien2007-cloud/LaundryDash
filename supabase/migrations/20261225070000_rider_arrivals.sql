-- The rider's phone works out its route and sends how many minutes are left to each stop. The student sees the
-- minutes to their hall, counting any stop before it, and the laundry sees its riders who are on a trip.

-- {"<trip id>": minutes, "laundry": minutes}. Read through the functions below only, because it covers every order the rider carries.
alter table public.rider_locations add column arrivals jsonb not null default '{}';
revoke select on public.rider_locations from authenticated;
grant select (rider_id, lat, lng, updated_at) on public.rider_locations to authenticated;

-- Without p_minutes it works as before, so phones with the older app keep working.
drop function public.report_location(double precision, double precision);
create function public.report_location(p_lat double precision, p_lng double precision, p_minutes jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v jsonb := '{}';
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
end $$;

-- For the student: where the rider coming to them is. Null when no rider is on the way or none has shared a place yet.
create function public.rider_on_map(p_order uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('lat', g.lat, 'lng', g.lng, 'updated_at', g.updated_at, 'vehicle', r.vehicle, 'minutes', g.arrivals->t.id::text,
    'other_stop_first', exists (select 1 from jsonb_each(g.arrivals) e where e.key <> t.id::text and e.value::text::numeric < (g.arrivals->>t.id::text)::numeric))
  from public.trips t join public.orders o on o.id = t.order_id join public.riders r on r.id = t.rider_id join public.rider_locations g on g.rider_id = r.id
  where o.id = p_order and o.student_id = (select auth.uid()) and g.updated_at >= t.accepted_at
    and ((t.kind = 'pickup' and t.status = 'accepted') or (t.kind = 'return' and t.status = 'collected'))
$$;

-- For the laundry: its riders who are on a trip. A rider's place is there only from when their trip began.
create function public.laundry_map() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v uuid := private.need_laundry();
begin
  return (select jsonb_build_object('laundry', jsonb_build_object('name', l.name, 'lat', l.lat, 'lng', l.lng),
    'riders', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', p.full_name, 'phone', p.phone, 'vehicle', r.vehicle, 'trips', x.trips,
        'place', case when g.updated_at >= x.since then jsonb_build_object('lat', g.lat, 'lng', g.lng) end,
        'updated_at', case when g.updated_at >= x.since then g.updated_at end,
        'minutes', case when g.updated_at >= x.since then g.arrivals->'laundry' end) order by p.full_name), '[]')
      from public.riders r join public.profiles p on p.id = r.id
      cross join lateral (select min(t.accepted_at) as since, jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'status', t.status, 'arrived_at', t.arrived_at,
          'order_number', o.order_number, 'hostel', jsonb_build_object('name', h.name, 'lat', h.lat, 'lng', h.lng)) order by o.order_number) as trips
        from public.trips t join public.orders o on o.id = t.order_id join public.hostels h on h.id = o.hostel_id
        where t.rider_id = r.id and t.status in ('accepted', 'collected')) x
      left join public.rider_locations g on g.rider_id = r.id
      where r.laundry_id = v and x.trips is not null))
    from public.laundries l where l.id = v);
end $$;

-- The same as before, and it says how the rider travels, for the riding time.
create or replace function public.rider_home() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.riders; v_home jsonb;
begin
  select * into r from public.riders where id = auth.uid();
  if r.id is not null and r.laundry_id is null then return jsonb_build_object('laundry', null); end if;
  v_home := private.read_rider_home() || jsonb_build_object('is_paused', r.is_paused, 'setup_done', r.setup_done_at is not null, 'vehicle', r.vehicle);
  return jsonb_set(v_home, '{trips}', (
    select coalesce(jsonb_agg(x.trip || coalesce((
        select jsonb_build_object('picked_up_at', p.collected_at, 'dropped_at', p.done_at)
        from public.trips b join public.trips p on p.order_id = b.order_id and p.kind = 'pickup' and p.status = 'done'
        where b.id = (x.trip->>'id')::uuid and b.kind = 'return'
        order by p.done_at desc limit 1), '{}') order by x.n), '[]')
    from jsonb_array_elements(v_home->'trips') with ordinality x(trip, n)));
end $$;

revoke execute on function public.report_location, public.rider_on_map, public.laundry_map from public, anon;
grant execute on function public.report_location, public.rider_on_map, public.laundry_map to authenticated;
