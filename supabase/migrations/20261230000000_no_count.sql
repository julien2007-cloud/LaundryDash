-- Nobody counts the clothes at pickup any more. The rider checks the order number, takes the bag and goes.
-- The list a customer makes when they order stays: the price range comes from it, and the laundry's weight sets the price.
-- orders.count_sent_at and count_confirmed_at stay too, for orders that were counted before this.

-- The same as before, but a pickup no longer waits for a count.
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

drop function public.submit_count(uuid, jsonb);
drop function public.confirm_count(uuid, boolean);
