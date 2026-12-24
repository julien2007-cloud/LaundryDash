-- What two rider screens need: the laundry's name before joining, and the times on "Trip complete".

-- Shows whose code this is, before the rider joins. Returns {"result": "found", "laundry", "address"},
-- or a result of "wrong" or "expired". A wrong code counts as a try, the same as in join_laundry,
-- so this can't be used to guess codes.
create function public.check_invite(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.riders; l public.laundries; v_phone text; v_laundry uuid;
begin
  select * into r from public.riders where id = auth.uid() for update;
  if not found then raise exception 'Only riders can do this'; end if;
  if r.laundry_id is not null then raise exception 'You already ride for a laundry'; end if;
  select phone into v_phone from public.profiles where id = r.id;
  perform 1 from public.rider_invites where phone = v_phone order by id for update;
  if not exists (select 1 from public.rider_invites where phone = v_phone and expires_at > now() and wrong_tries < 5) then
    return jsonb_build_object('result', 'expired');
  end if;
  select laundry_id into v_laundry from public.rider_invites where phone = v_phone and expires_at > now() and wrong_tries < 5
    and code = regexp_replace(coalesce(p_code, ''), '\D', '', 'g') limit 1;
  if not found then
    update public.rider_invites set wrong_tries = wrong_tries + 1 where phone = v_phone;
    return jsonb_build_object('result', 'wrong');
  end if;
  select * into l from public.laundries where id = v_laundry;
  return jsonb_build_object('result', 'found', 'laundry', l.name, 'address', l.address);
end $$;

-- The same as before, and a return trip also says when its order was picked up and dropped off.
create or replace function public.rider_home() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.riders; v_home jsonb;
begin
  select * into r from public.riders where id = auth.uid();
  if r.id is not null and r.laundry_id is null then return jsonb_build_object('laundry', null); end if;
  v_home := private.read_rider_home() || jsonb_build_object('is_paused', r.is_paused, 'setup_done', r.setup_done_at is not null);
  return jsonb_set(v_home, '{trips}', (
    select coalesce(jsonb_agg(x.trip || coalesce((
        select jsonb_build_object('picked_up_at', p.collected_at, 'dropped_at', p.done_at)
        from public.trips b join public.trips p on p.order_id = b.order_id and p.kind = 'pickup' and p.status = 'done'
        where b.id = (x.trip->>'id')::uuid and b.kind = 'return'
        order by p.done_at desc limit 1), '{}') order by x.n), '[]')
    from jsonb_array_elements(v_home->'trips') with ordinality x(trip, n)));
end $$;

revoke execute on function public.check_invite from public, anon;
grant execute on function public.check_invite to authenticated;
