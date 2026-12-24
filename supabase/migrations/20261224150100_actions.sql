-- Every change to an order goes through one of these functions. Each checks who
-- is asking and whether the order is in the right state.

-- ── Helpers (not callable from the app) ─────────────────────────────────────

create function private.touch() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
create trigger touch before update on public.orders for each row execute function private.touch();
create trigger touch before update on public.trips for each row execute function private.touch();

-- Screens listen to orders and trips only, so a trip change nudges its order.
create function private.nudge_order() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.orders set updated_at = now() where id = new.order_id;
  return null;
end $$;
create trigger nudge after insert or update of status, rider_id, arrived_at on public.trips
  for each row execute function private.nudge_order();

create function private.notify(p_user uuid, p_order uuid, p_title text, p_message text) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, order_id, title, message)
  select p_user, p_order, p_title, p_message where p_user is not null
$$;

-- Sends each notification to the phone through Expo's push service.
create function private.send_push() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_token text;
begin
  select push_token into v_token from public.profiles where id = new.user_id;
  if v_token is not null then
    perform net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      headers := '{"Content-Type": "application/json"}'::jsonb,
      body := jsonb_build_object('to', v_token, 'title', new.title, 'body', new.message,
        'sound', 'default', 'priority', 'high', 'channelId', 'orders',
        'data', jsonb_build_object('orderId', new.order_id)));
  end if;
  return null;
exception when others then
  raise warning 'push failed: %', sqlerrm;  -- an alert must never undo an order change
  return null;
end $$;
create trigger send_push after insert on public.notifications for each row execute function private.send_push();

create function private.money(p int) returns text language sql immutable set search_path = '' as
$$ select 'GH₵' || to_char(p / 100.0, 'FM999990.00') $$;

create function private.laundry_owner(p_laundry uuid) returns uuid
language sql stable security definer set search_path = '' as $$ select owner_id from public.laundries where id = p_laundry $$;

create function private.active_trips(p_rider uuid) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.trips where rider_id = p_rider and status in ('accepted', 'collected')
$$;

-- Closes a trip nobody took.
create function private.no_rider(p_trip uuid) returns void language plpgsql security definer set search_path = '' as $$
declare t public.trips; o public.orders; v_name text;
begin
  update public.trips set status = 'no_rider' where id = p_trip and status = 'offering' returning * into t;
  if not found then return; end if;
  update public.trip_offers set answer = 'closed' where trip_id = p_trip and answer = 'pending';
  if t.kind = 'pickup' then
    update public.orders set status = 'no_rider' where id = t.order_id returning * into o;
    select name into v_name from public.laundries where id = o.laundry_id;
    perform private.notify(o.student_id, o.id, 'No rider available',
      v_name || ' has no free rider right now. Your order was not placed.');
  else
    select * into o from public.orders where id = t.order_id;
    perform private.notify(private.laundry_owner(o.laundry_id), o.id, 'No rider for order ' || o.order_number,
      'Nobody took the return trip. Open the order to ask your riders again.');
  end if;
end $$;

-- Creates a trip and offers it to every free rider of the order's own laundry.
create function private.offer_trip(p_order uuid, p_kind public.trip_kind) returns void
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
      and private.active_trips(r.id) < s.max_trips_per_rider;
  get diagnostics v_count = row_count;
  if v_count = 0 then perform private.no_rider(v_trip); return; end if;
  perform private.notify(f.rider_id, null,
    case p_kind when 'pickup' then 'New order ' else 'Return trip for order ' end || o.order_number,
    'Open the app to accept or decline.')
  from public.trip_offers f where f.trip_id = v_trip;
end $$;

-- No answer in time counts as a decline.
create function private.expire_offers() returns void language plpgsql security definer set search_path = '' as $$
declare v_trip uuid;
begin
  for v_trip in
    select t.id from public.trips t where t.status = 'offering'
      and not exists (select 1 from public.trip_offers f
        where f.trip_id = t.id and f.answer = 'pending' and f.expires_at > now())
    order by t.id for update skip locked
  loop
    update public.trip_offers set answer = 'expired' where trip_id = v_trip and answer = 'pending';
    perform private.no_rider(v_trip);
  end loop;
end $$;

create function private.set_price(p_order uuid, p_kg numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  update public.orders set status = 'priced', final_kg = p_kg, final_price = round(p_kg * price_per_kg)
    where id = p_order returning * into o;
  perform private.notify(o.student_id, o.id, 'Your price is ' || private.money(o.final_price),
    'Your clothes weigh ' || o.final_kg || ' kg. Pay now so washing can start.');
end $$;

-- Works out the estimate again from the order's list.
create function private.set_estimate(p_order uuid) returns void
language sql security definer set search_path = '' as $$
  update public.orders o set estimated_kg = e.kg, estimated_price = round(e.kg * o.price_per_kg)
  from (select round(sum(quantity * estimated_kg), 2) as kg from public.order_items where order_id = p_order) e
  where o.id = p_order
$$;

create function private.last_weighing(p_order uuid) returns public.weighings
language sql stable security definer set search_path = '' as $$
  select * from public.weighings where order_id = p_order order by attempt desc limit 1
$$;

-- Loads and locks an order for the laundry that owns it.
create function private.my_laundry_order(p_order uuid) returns public.orders
language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  select * into o from public.orders
    where id = p_order and laundry_id = private.my_laundry() and placed_at is not null for update;
  if not found then raise exception 'Order not found'; end if;
  return o;
end $$;
create function private.my_student_order(p_order uuid) returns public.orders
language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order and student_id = auth.uid() for update;
  if not found then raise exception 'Order not found'; end if;
  return o;
end $$;

-- ── Accounts ────────────────────────────────────────────────────────────────

-- Everyone who signs up in the app is a student. Founders turn an account into a
-- rider or a laundry with the two functions at the end of this file.
create function private.new_user() returns trigger language plpgsql security definer set search_path = '' as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb); v_hostel uuid;
begin
  select id into v_hostel from public.hostels where id::text = m->>'hostel_id';
  insert into public.profiles (id, full_name, phone, hostel_id, room) values (
    new.id, left(coalesce(m->>'full_name', ''), 100), coalesce(new.phone, ''),
    v_hostel, left(coalesce(m->>'room', ''), 30));
  insert into public.student_verifications (student_id, student_number)
    values (new.id, left(coalesce(m->>'student_number', ''), 40));
  return new;
end $$;
create trigger new_user after insert on auth.users for each row execute function private.new_user();

create function public.submit_student_id(p_front text, p_back text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from storage.objects where bucket_id = 'student-ids'
      and name in (p_front, p_back) and (storage.foldername(name))[1] = auth.uid()::text) <> 2 then
    raise exception 'Add both photos first';
  end if;
  update public.student_verifications
    set front_photo = p_front, back_photo = p_back, status = 'pending', note = null, updated_at = now()
    where student_id = auth.uid() and status in ('incomplete', 'rejected');
  if not found then raise exception 'Your ID has already been sent'; end if;
end $$;

-- App stores require deletion inside the app. Finished orders stay, without the person's name.
create function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select role from public.profiles where id = auth.uid()) is distinct from 'student' then
    raise exception 'Ask Laundry Dash to close a rider or laundry account';
  end if;
  if exists (select 1 from public.orders where student_id = auth.uid()
      and status not in ('delivered', 'cancelled', 'no_rider')) then
    raise exception 'You can delete your account once your current orders are finished';
  end if;
  delete from auth.users where id = auth.uid();
end $$;

-- ── Student ─────────────────────────────────────────────────────────────────

create function public.open_laundries()
returns table (id uuid, name text, price_per_kg int, wash_minutes int, riders_online int, lat double precision, lng double precision)
language sql stable security definer set search_path = '' as $$
  select l.id, l.name, l.price_per_kg, l.wash_minutes,
    (select count(*)::int from public.riders r where r.laundry_id = l.id and r.is_online), l.lat, l.lng
  from public.laundries l where l.is_open and auth.uid() is not null
  order by 5 desc, l.price_per_kg, l.name
$$;

create function private.check_items(p_items jsonb) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one item';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_items) i(item_id int, quantity int)
      left join public.clothing_items c on c.id = i.item_id and c.is_active
      where c.id is null or i.quantity is null or i.quantity not between 1 and 99) then
    raise exception 'Something in the clothes list is not valid. Please check it';
  end if;
end $$;

-- p_items: [{"item_id": 1, "quantity": 4}, ...]
-- p_price_per_kg is the price the student saw. If it has changed, they must look again.
create function public.place_order(p_laundry uuid, p_items jsonb, p_price_per_kg int) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s public.app_settings; p public.profiles; l public.laundries; v_id uuid;
begin
  select * into s from public.app_settings;
  select * into p from public.profiles where id = auth.uid() and role = 'student';
  if not found then raise exception 'Only students can order'; end if;
  if s.require_verified_student and not exists (select 1 from public.student_verifications
      where student_id = p.id and status = 'approved') then
    raise exception 'We are still checking your student ID';
  end if;
  if p.hostel_id is null then raise exception 'Add your hostel first'; end if;
  select * into l from public.laundries where id = p_laundry and is_open;
  if not found then raise exception 'This laundry has just closed'; end if;
  if l.price_per_kg <> p_price_per_kg then
    raise exception 'This laundry has just changed its price. Please look again';
  end if;
  if exists (select 1 from public.orders where student_id = p.id and status = 'requested') then
    raise exception 'You already have a request waiting for a rider';
  end if;

  perform private.check_items(p_items);
  insert into public.orders (student_id, laundry_id, hostel_id, room, price_per_kg, weight_limit_percent)
    values (p.id, l.id, p.hostel_id, p.room, l.price_per_kg, s.weight_limit_percent) returning id into v_id;
  insert into public.order_items (order_id, item_id, quantity, ordered_quantity, estimated_kg)
    select v_id, c.id, i.quantity, i.quantity, c.estimated_kg
    from jsonb_to_recordset(p_items) i(item_id int, quantity int) join public.clothing_items c on c.id = i.item_id;
  perform private.set_estimate(v_id);
  perform private.offer_trip(v_id, 'pickup');
  return v_id;
end $$;

create function public.cancel_order(p_order uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders; t public.trips;
begin
  -- Same lock order as answer_offer (trip, then order), so the two can't deadlock.
  select * into t from public.trips where order_id = p_order and status in ('offering', 'accepted', 'collected') for update;
  o := private.my_student_order(p_order);
  if o.status not in ('requested', 'placed') then raise exception 'It is too late to cancel this order'; end if;
  update public.orders set status = 'cancelled' where id = o.id;
  update public.trips set status = 'cancelled' where id = t.id;
  update public.trip_offers set answer = 'closed' where trip_id = t.id and answer = 'pending';
  if t.rider_id is not null then
    perform private.notify(t.rider_id, null, 'Order ' || o.order_number || ' cancelled', 'The student cancelled. You can stop this trip.');
    perform private.notify(private.laundry_owner(o.laundry_id), o.id, 'Order ' || o.order_number || ' cancelled', 'The student cancelled before pickup.');
  end if;
end $$;

-- The student agrees with the rider's count, which locks the list, or asks for another count.
create function public.confirm_count(p_order uuid, p_agree boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_rider uuid;
begin
  o := private.my_student_order(p_order);
  if o.status <> 'placed' or o.count_sent_at is null then raise exception 'There is no count to confirm'; end if;
  if o.count_confirmed_at is not null then return; end if;
  select rider_id into v_rider from public.trips where order_id = o.id and status = 'accepted';
  if p_agree then
    update public.orders set count_confirmed_at = now() where id = o.id;
    perform private.notify(v_rider, null, 'Count confirmed', 'You can take order ' || o.order_number || ' now.');
  else
    update public.orders set count_sent_at = null where id = o.id;
    perform private.notify(v_rider, null, 'Count order ' || o.order_number || ' again', 'The student does not agree with the count.');
  end if;
  update public.trips set updated_at = now() where order_id = o.id and status = 'accepted'; -- refreshes the rider's screen
end $$;

-- After one re-weigh with no agreement, the founders decide.
create function public.answer_weight_check(p_order uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders; w public.weighings;
begin
  o := private.my_student_order(p_order);
  if o.status <> 'weight_check' then raise exception 'There is no weight to check'; end if;
  w := private.last_weighing(o.id);
  if p_approve then
    perform private.set_price(o.id, w.kg);
  elsif w.attempt = 1 then
    update public.orders set status = 'reweigh' where id = o.id;
    perform private.notify(private.laundry_owner(o.laundry_id), o.id, 'Weigh order ' || o.order_number || ' again',
      'The student asked for a re-weigh.');
  else
    update public.orders set status = 'disputed' where id = o.id;
    perform private.notify(private.laundry_owner(o.laundry_id), o.id, 'Order ' || o.order_number || ' is on hold',
      'Laundry Dash will look at the photos and decide the weight.');
  end if;
end $$;

-- ── Rider ───────────────────────────────────────────────────────────────────

create function public.set_online(p_online boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.riders set is_online = p_online where id = auth.uid();
  if not found then raise exception 'Only riders can do this'; end if;
end $$;

-- Returns 'accepted', 'declined', 'taken' (another rider was first), 'closed' or 'full'.
create function public.answer_offer(p_offer uuid, p_accept boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare f public.trip_offers; t public.trips; o public.orders; s public.app_settings;
begin
  select * into f from public.trip_offers where id = p_offer and rider_id = auth.uid();
  if not found then raise exception 'Request not found'; end if;
  -- Locking the rider stops two taps from taking three orders. Locking the trip
  -- means that when two riders tap together, exactly one gets it.
  perform 1 from public.riders where id = f.rider_id for update;
  select * into t from public.trips where id = f.trip_id for update;
  select * into f from public.trip_offers where id = p_offer;
  if t.status <> 'offering' then
    return case when t.rider_id = auth.uid() then 'accepted' when t.rider_id is not null then 'taken' else 'closed' end;
  end if;
  if f.answer <> 'pending' or f.expires_at <= now() then return 'closed'; end if;

  if not p_accept then
    update public.trip_offers set answer = 'declined' where id = f.id;
    if not exists (select 1 from public.trip_offers where trip_id = t.id and answer = 'pending') then
      perform private.no_rider(t.id);
    end if;
    return 'declined';
  end if;

  select * into s from public.app_settings;
  if private.active_trips(f.rider_id) >= s.max_trips_per_rider then return 'full'; end if;

  update public.trip_offers set answer = 'accepted' where id = f.id;
  update public.trip_offers set answer = 'closed' where trip_id = t.id and answer = 'pending';
  update public.trips set status = 'accepted', rider_id = f.rider_id, accepted_at = now() where id = t.id;
  if t.kind = 'pickup' then
    update public.orders set status = 'placed', placed_at = now() where id = t.order_id returning * into o;
    perform private.notify(o.student_id, o.id, 'Your order is placed', 'A rider accepted and is on the way to you.');
    perform private.notify(private.laundry_owner(o.laundry_id), o.id, 'New order ' || o.order_number, 'Your rider is collecting it now.');
  else
    select * into o from public.orders where id = t.order_id;
    perform private.notify(private.laundry_owner(o.laundry_id), o.id, 'Rider coming for order ' || o.order_number, 'Have the clean clothes ready.');
  end if;
  return 'accepted';
end $$;

-- The rider's count at the hostel. It may correct what the student listed.
create function public.submit_count(p_trip uuid, p_items jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.trips; o public.orders;
begin
  select * into t from public.trips where id = p_trip and rider_id = auth.uid() for update;
  if not found or t.kind <> 'pickup' or t.status <> 'accepted' then raise exception 'This order can not be counted now'; end if;
  select * into o from public.orders where id = t.order_id for update;
  if o.count_confirmed_at is not null then raise exception 'The student has already confirmed the count'; end if;
  perform private.check_items(p_items);
  update public.order_items set quantity = 0 where order_id = o.id;
  insert into public.order_items (order_id, item_id, quantity, ordered_quantity, estimated_kg)
    select o.id, c.id, i.quantity, 0, c.estimated_kg
    from jsonb_to_recordset(p_items) i(item_id int, quantity int) join public.clothing_items c on c.id = i.item_id
    on conflict (order_id, item_id) do update set quantity = excluded.quantity;
  perform private.set_estimate(o.id);
  update public.orders set count_sent_at = now() where id = o.id;
  update public.trips set arrived_at = coalesce(arrived_at, now()) where id = t.id;
  perform private.notify(o.student_id, o.id, 'Check the count', 'Your rider counted your clothes. Confirm the list in the app.');
end $$;

-- p_step: 'arrived', 'collected' or 'done'
create function public.update_trip(p_trip uuid, p_step text) returns void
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
        perform private.notify(o.student_id, o.id, 'Your rider is here', 'Bring your clothes to the hostel entrance.');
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

create function public.report_location(p_lat double precision, p_lng double precision) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.active_trips(auth.uid()) = 0 then return; end if;
  insert into public.rider_locations (rider_id, lat, lng) values (auth.uid(), p_lat, p_lng)
    on conflict (rider_id) do update set lat = excluded.lat, lng = excluded.lng, updated_at = now();
end $$;

-- ── Laundry ─────────────────────────────────────────────────────────────────

create function public.update_laundry(p_open boolean, p_price_per_kg int, p_wash_minutes int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.laundries set is_open = coalesce(p_open, is_open), price_per_kg = coalesce(p_price_per_kg, price_per_kg),
    wash_minutes = coalesce(p_wash_minutes, wash_minutes) where owner_id = auth.uid();
  if not found then raise exception 'Only a laundry can do this'; end if;
end $$;

-- The laundry enters a weight and a photo, never a price.
-- Within the limit above our estimate: billed at the actual weight. Above it: the student decides.
create function public.set_weight(p_order uuid, p_kg numeric, p_photo text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_kg numeric := round(p_kg, 2);
begin
  o := private.my_laundry_order(p_order);
  if o.status not in ('at_laundry', 'reweigh') then raise exception 'This order can not be weighed now'; end if;
  if v_kg is null or v_kg < 0.1 or v_kg > 100 then raise exception 'Enter a weight between 0.1 and 100 kg'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'scale-photos' and name = p_photo
      and (storage.foldername(name))[1] = o.id::text) then
    raise exception 'Take a photo of the scale first';
  end if;
  if exists (select 1 from public.weighings where scale_photo = p_photo) then
    raise exception 'Take a new photo of the scale';
  end if;
  insert into public.weighings (order_id, attempt, kg, scale_photo, recorded_by)
    values (o.id, (select count(*) + 1 from public.weighings where order_id = o.id), v_kg, p_photo, auth.uid());
  if v_kg <= o.estimated_kg * (100 + o.weight_limit_percent) / 100 then
    perform private.set_price(o.id, v_kg);
  else
    update public.orders set status = 'weight_check' where id = o.id;
    perform private.notify(o.student_id, o.id, 'Your clothes weigh more than we estimated',
      'The laundry weighed ' || v_kg || ' kg. Look at the photo, then approve it or ask for a re-weigh.');
  end if;
end $$;

create function public.start_wash(p_order uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  o := private.my_laundry_order(p_order);
  if o.status <> 'priced' then raise exception 'This order can not be washed now'; end if;
  if o.paid_at is null then raise exception 'The student has not paid yet'; end if;
  update public.orders set status = 'washing', wash_started_at = now(),
    wash_ends_at = now() + make_interval(mins => (select wash_minutes from public.laundries where id = o.laundry_id))
    where id = o.id;
  perform private.notify(o.student_id, o.id, 'Washing has started', 'Follow the countdown in the app.');
end $$;

create function public.add_wash_time(p_order uuid, p_minutes int) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  o := private.my_laundry_order(p_order);
  if o.status <> 'washing' or p_minutes not in (15, 30, 60) then raise exception 'You can not add time now'; end if;
  update public.orders set wash_ends_at = greatest(wash_ends_at, now()) + make_interval(mins => p_minutes) where id = o.id;
  perform private.notify(o.student_id, o.id, 'Your laundry needs a little longer', 'The laundry added ' || p_minutes || ' minutes.');
end $$;

create function public.mark_ready(p_order uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  o := private.my_laundry_order(p_order);
  if o.status <> 'washing' then raise exception 'This order is not being washed'; end if;
  update public.orders set status = 'ready' where id = o.id;
  perform private.notify(o.student_id, o.id, 'Your clothes are clean', 'We are asking a rider to bring them back.');
  perform private.offer_trip(o.id, 'return');
end $$;

create function public.request_return(p_order uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  o := private.my_laundry_order(p_order);
  if o.status <> 'ready' or exists (select 1 from public.trips where order_id = o.id and status in ('offering', 'accepted', 'collected')) then
    raise exception 'A rider has already been asked';
  end if;
  perform private.offer_trip(o.id, 'return');
end $$;

-- ── What each screen reads ──────────────────────────────────────────────────

create function private.items_json(p_order uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('item_id', c.id, 'category_id', c.category_id, 'name', c.name,
      'quantity', i.quantity, 'ordered_quantity', i.ordered_quantity) order by c.category_id, c.id), '[]')
  from public.order_items i join public.clothing_items c on c.id = i.item_id where i.order_id = p_order
$$;

-- One order for its student or its laundry.
create function public.get_order(p_order uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_student boolean; r jsonb;
begin
  perform private.expire_offers();
  select * into o from public.orders where id = p_order;
  v_student := o.student_id = auth.uid();
  if o.id is null or not (coalesce(v_student, false)
      or coalesce(o.laundry_id = private.my_laundry() and o.placed_at is not null, false)) then
    raise exception 'Order not found';
  end if;
  select to_jsonb(o) || jsonb_build_object(
    'items', private.items_json(o.id),
    'laundry', (select jsonb_build_object('id', l.id, 'name', l.name, 'phone', l.phone, 'lat', l.lat, 'lng', l.lng, 'wash_minutes', l.wash_minutes)
      from public.laundries l where l.id = o.laundry_id),
    'hostel', (select jsonb_build_object('name', h.name, 'lat', h.lat, 'lng', h.lng) from public.hostels h where h.id = o.hostel_id),
    'student', (select jsonb_build_object('name', p.full_name, 'phone', p.phone) from public.profiles p where p.id = o.student_id),
    'weighing', (select jsonb_build_object('kg', w.kg, 'photo', w.scale_photo, 'at', w.created_at, 'attempt', w.attempt)
      from public.weighings w where w.order_id = o.id order by w.attempt desc limit 1),
    'payment_channel', (select p.channel from public.payments p where p.order_id = o.id and p.status = 'paid' limit 1),
    'asked_riders', (select count(*) from public.trip_offers f join public.trips t on t.id = f.trip_id where t.order_id = o.id and t.status = 'offering'),
    'offer_expires_at', (select max(f.expires_at) from public.trip_offers f join public.trips t on t.id = f.trip_id where t.order_id = o.id and t.status = 'offering'),
    'trip', (select jsonb_build_object('id', t.id, 'kind', t.kind, 'status', t.status, 'arrived_at', t.arrived_at,
        'collected_at', t.collected_at, 'done_at', t.done_at, 'rider_id', t.rider_id,
        'rider_name', p.full_name, 'rider_phone', case when t.status in ('accepted', 'collected') then p.phone end)
      from public.trips t left join public.profiles p on p.id = t.rider_id
      where t.order_id = o.id order by t.created_at desc limit 1)
  ) into r;
  return r;
end $$;

create function public.laundry_home() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.laundries;
begin
  perform private.expire_offers();
  select * into l from public.laundries where owner_id = auth.uid();
  if not found then raise exception 'This account has no laundry yet'; end if;
  return jsonb_build_object(
    'laundry', to_jsonb(l),
    'riders_online', (select count(*) from public.riders where laundry_id = l.id and is_online),
    'riders', (select coalesce(jsonb_agg(jsonb_build_object('name', p.full_name, 'phone', p.phone, 'is_online', r.is_online) order by p.full_name), '[]')
      from public.riders r join public.profiles p on p.id = r.id where r.laundry_id = l.id),
    'orders', (select coalesce(jsonb_agg(x order by x.placed_at), '[]') from (
      select o.id, o.order_number, o.status, o.placed_at, o.delivered_at, o.paid_at, o.final_kg, o.final_price, o.wash_ends_at,
        p.full_name as student_name,
        (select sum(quantity)::int from public.order_items i where i.order_id = o.id) as item_count,
        (select t.status from public.trips t where t.order_id = o.id order by t.created_at desc limit 1) as trip_status
      from public.orders o left join public.profiles p on p.id = o.student_id
      where o.laundry_id = l.id and o.placed_at is not null
        and (o.status not in ('delivered', 'cancelled') or o.delivered_at > now() - interval '24 hours')) x));
end $$;

-- Offers show where, never the map position or a phone number. Those come only with an accepted trip.
-- The rider never sees a price.
create function public.rider_home() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.riders;
begin
  perform private.expire_offers();
  select * into r from public.riders where id = auth.uid();
  if not found then raise exception 'This account is not linked to a laundry yet'; end if;
  return jsonb_build_object(
    'is_online', r.is_online,
    'laundry', (select jsonb_build_object('name', name, 'lat', lat, 'lng', lng, 'phone', phone) from public.laundries where id = r.laundry_id),
    'trips_today', (select count(*) from public.trips where rider_id = r.id and status = 'done' and done_at >= date_trunc('day', now())),
    'offers', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', f.id, 'kind', t.kind, 'expires_at', f.expires_at, 'order_number', o.order_number,
        'hostel', h.name, 'room', o.room, 'student', p.full_name, 'items', private.items_json(o.id),
        'asked_riders', (select count(*) from public.trip_offers x where x.trip_id = t.id)) order by f.created_at), '[]')
      from public.trip_offers f join public.trips t on t.id = f.trip_id join public.orders o on o.id = t.order_id
        join public.hostels h on h.id = o.hostel_id left join public.profiles p on p.id = o.student_id
      where f.rider_id = r.id and f.answer = 'pending' and f.expires_at > now() and t.status = 'offering'
        and private.active_trips(r.id) < (select max_trips_per_rider from public.app_settings)),
    'trips', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', t.id, 'kind', t.kind, 'status', t.status, 'arrived_at', t.arrived_at, 'accepted_at', t.accepted_at,
        'order_number', o.order_number, 'hostel', jsonb_build_object('name', h.name, 'lat', h.lat, 'lng', h.lng),
        'room', o.room, 'student', p.full_name, 'student_phone', p.phone, 'items', private.items_json(o.id),
        'count_sent', o.count_sent_at is not null, 'count_confirmed', o.count_confirmed_at is not null
      ) order by t.accepted_at), '[]')
      from public.trips t join public.orders o on o.id = t.order_id
        join public.hostels h on h.id = o.hostel_id left join public.profiles p on p.id = o.student_id
      where t.rider_id = r.id and t.status in ('accepted', 'collected')));
end $$;

-- ── Payments ────────────────────────────────────────────────────────────────

-- Called only by the server after the payment provider confirms.
create function public.mark_paid(p_reference text, p_amount int, p_currency text, p_channel text) returns text
language plpgsql security definer set search_path = '' as $$
declare p public.payments; o public.orders;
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
  update public.payments set paid_at = now(),
    status = case when o.paid_at is null then 'paid' else 'duplicate' end::public.payment_status, -- duplicate = refund it
    channel = case p_channel when 'mobile_money' then 'mobile_money' when 'bank_transfer' then 'bank_transfer' else 'other' end::public.payment_channel
    where id = p.id;
  if o.paid_at is not null then return 'duplicate'; end if;
  update public.orders set paid_at = now() where id = o.id;
  perform private.notify(private.laundry_owner(o.laundry_id), o.id, 'Order ' || o.order_number || ' is paid', 'You can start washing.');
  return 'paid';
end $$;

-- Practice payments. Works only while app_settings.test_payments is true.
create function public.pay_test(p_order uuid, p_channel public.payment_channel) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_ref text;
begin
  if not (select test_payments from public.app_settings) then raise exception 'Test payments are off'; end if;
  o := private.my_student_order(p_order);
  if o.status <> 'priced' or o.paid_at is not null then raise exception 'There is nothing to pay'; end if;
  v_ref := 'test-' || gen_random_uuid();
  insert into public.payments (order_id, amount, channel, reference) values (o.id, o.final_price, p_channel, v_ref);
  perform public.mark_paid(v_ref, o.final_price, 'GHS', p_channel::text);
end $$;

-- ── For the founders, run in the Supabase SQL editor ────────────────────────

-- 020 000 0142 and +233 20 000 0142 both become 233200000142, the form Supabase stores.
create function private.phone_key(p text) returns text language sql immutable set search_path = '' as
$$ select regexp_replace(regexp_replace(p, '\D', '', 'g'), '^0', '233') $$;

-- select make_laundry('020 000 0150', 'Fresh Fold', 5.6, -0.18, 1500);  -- 1500 = GH₵15.00 per kg
create function public.make_laundry(p_phone text, p_name text, p_lat double precision, p_lng double precision, p_price_per_kg int) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_id uuid;
begin
  update public.profiles set role = 'laundry' where phone = private.phone_key(p_phone) returning id into v_user;
  if v_user is null then raise exception 'No account uses %', p_phone; end if;
  delete from public.student_verifications where student_id = v_user;
  insert into public.laundries (owner_id, name, lat, lng, price_per_kg) values (v_user, p_name, p_lat, p_lng, p_price_per_kg) returning id into v_id;
  return v_id;
end $$;

-- select make_rider('020 000 0150', 'Fresh Fold');
create function public.make_rider(p_phone text, p_laundry text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_laundry uuid;
begin
  select id into strict v_laundry from public.laundries where name = p_laundry;
  update public.profiles set role = 'rider' where phone = private.phone_key(p_phone) returning id into v_user;
  if v_user is null then raise exception 'No account uses %', p_phone; end if;
  delete from public.student_verifications where student_id = v_user;
  insert into public.riders (id, laundry_id) values (v_user, v_laundry) on conflict (id) do update set laundry_id = excluded.laundry_id;
end $$;

-- select approve_student('020 000 0150');
create function public.approve_student(p_phone text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  update public.student_verifications v set status = 'approved', updated_at = now()
    from public.profiles p where p.id = v.student_id and p.phone = private.phone_key(p_phone) returning v.student_id into v_user;
  if v_user is null then raise exception 'No student uses %', p_phone; end if;
  perform private.notify(v_user, null, 'You are verified', 'You can now order laundry.');
end $$;

-- select settle_dispute(482, 3.2);  -- order number, weight to charge for
create function public.settle_dispute(p_order_number int, p_kg numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  select id into v_id from public.orders where order_number = p_order_number and status = 'disputed' for update;
  if v_id is null then raise exception 'Order % has no open dispute', p_order_number; end if;
  perform private.set_price(v_id, round(p_kg, 2));
end $$;

-- select * from laundry_fairness;
-- A laundry whose average sits well above the others deserves a visit.
create view public.laundry_fairness with (security_invoker = true) as
  select l.name, count(*) as weighed_orders,
    round(avg(o.final_kg / nullif(o.estimated_kg, 0)) * 100 - 100, 1) as avg_percent_above_estimate,
    count(*) filter (where exists (select 1 from public.weighings w where w.order_id = o.id and w.attempt > 1)) as re_weighed
  from public.orders o join public.laundries l on l.id = o.laundry_id
  where o.final_kg is not null group by l.name order by 3 desc;

-- ── Who may call what ───────────────────────────────────────────────────────

revoke execute on all functions in schema public from public, anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
grant execute on function
  public.submit_student_id, public.delete_my_account, public.open_laundries, public.place_order, public.cancel_order,
  public.confirm_count, public.answer_weight_check, public.set_online, public.answer_offer,
  public.submit_count, public.update_trip, public.report_location, public.update_laundry, public.set_weight,
  public.start_wash, public.add_wash_time, public.mark_ready, public.request_return,
  public.get_order, public.laundry_home, public.rider_home, public.pay_test
  to authenticated;
revoke all on public.laundry_fairness from anon, authenticated;
grant execute on function public.mark_paid to service_role;
grant select, insert, update on public.payments, public.orders, public.profiles to service_role;

-- Only the policy helpers stay callable; everything else in private is internal.
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.my_laundry, private.can_follow_rider, private.can_see_order_folder, private.can_add_scale_photo to authenticated;

select cron.schedule('expire-offers', '10 seconds', 'select private.expire_offers()');
