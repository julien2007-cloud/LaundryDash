-- Students choose a hall, so the two messages that said "hostel" now say "hall".
-- Everything else in these functions is unchanged.

create or replace function public.place_order(p_laundry uuid, p_items jsonb, p_price_per_kg int, p_transport_fee int, p_package uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s public.app_settings; p public.profiles; l public.laundries; k public.laundry_packages; v_id uuid;
begin
  select * into s from public.app_settings;
  select * into p from public.profiles where id = auth.uid() and role = 'student';
  if not found then raise exception 'Only students can order'; end if;
  if s.require_verified_student and not exists (select 1 from public.student_verifications
      where student_id = p.id and status = 'approved') then
    raise exception 'We are still checking your student ID';
  end if;
  if p.hostel_id is null then raise exception 'Add your hall first'; end if;
  select * into l from public.laundries where id = p_laundry and is_open and status = 'active';
  if not found then raise exception 'This laundry has just closed'; end if;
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
    values (p.id, l.id, p.hostel_id, p.room, p_price_per_kg, s.weight_limit_percent,
      coalesce(k.name, 'Wash and fold'), k.id, coalesce(k.wash_minutes, l.wash_minutes), l.transport_fee,
      s.commission_percent, s.commission_on_transport) returning id into v_id;
  insert into public.order_items (order_id, item_id, quantity, ordered_quantity, estimated_kg)
    select v_id, c.id, i.quantity, i.quantity, c.estimated_kg
    from jsonb_to_recordset(p_items) i(item_id int, quantity int) join public.clothing_items c on c.id = i.item_id;
  perform private.set_estimate(v_id);
  perform private.offer_trip(v_id, 'pickup');
  return v_id;
end $$;

-- p_step: 'arrived', 'collected' or 'done'
create or replace function public.update_trip(p_trip uuid, p_step text) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.trips; o public.orders;
begin
  select * into t from public.trips where id = p_trip and rider_id = auth.uid() for update;
  if not found then raise exception 'Trip not found'; end if;
  select * into o from public.orders where id = t.order_id for update;

  if p_step = 'arrived' and t.status = 'accepted' then
    if t.arrived_at is null then
      update public.trips set arrived_at = now() where id = t.id;
      if t.kind = 'pickup' then
        perform private.notify(o.student_id, o.id, 'Your rider is here', 'Bring your clothes to the hall entrance.');
      end if;
    end if;
  elsif p_step = 'collected' and t.status = 'accepted' then
    if t.kind = 'pickup' and o.count_confirmed_at is null then
      raise exception 'The student must confirm the count first';
    end if;
    update public.trips set status = 'collected', arrived_at = coalesce(arrived_at, now()), collected_at = now() where id = t.id;
    update public.orders set status = case t.kind when 'pickup' then 'picked_up' else 'returning' end::public.order_status where id = o.id;
    if t.kind = 'return' then
      perform private.notify(o.student_id, o.id, 'Your clean clothes are on the way', 'Follow your rider in the app.');
    end if;
  elsif p_step = 'done' and t.status = 'collected' then
    update public.trips set status = 'done', done_at = now() where id = t.id;
    if t.kind = 'pickup' then
      update public.orders set status = 'at_laundry' where id = o.id;
      perform private.notify(private.laundry_owner(o.laundry_id), o.id, 'Order ' || o.order_number || ' has arrived', 'Weigh the clothes to set the price.');
    else
      update public.orders set status = 'delivered', delivered_at = now() where id = o.id;
      perform private.notify(o.student_id, o.id, 'Your clothes are back', 'Order ' || o.order_number || ' was delivered.');
    end if;
  else
    raise exception 'This trip has already moved on';
  end if;
end $$;
