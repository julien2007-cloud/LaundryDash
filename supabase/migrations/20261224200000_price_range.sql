-- Before weighing, the student sees a price range, not one figure.
-- The range is weight_limit_percent below and above the estimated weight, plus transport,
-- rounded outward to whole cedis. A price above the top needs the student's approval.

alter table public.orders
  add column estimated_low int not null default 0,
  add column estimated_high int not null default 0;
grant select (estimated_low, estimated_high) on public.orders to authenticated;

-- src/lib/format.ts has the same sum for orders that are not sent yet. Keep the two alike.
create function private.price_limit(p_kg numeric, p_price_per_kg int, p_transport_fee int, p_percent int) returns numeric
language sql immutable set search_path = '' as $$
  select (p_kg * p_price_per_kg * greatest(0, 100 + p_percent) / 100 + p_transport_fee) / 100
$$;

create or replace function private.set_estimate(p_order uuid) returns void
language sql security definer set search_path = '' as $$
  update public.orders o set estimated_kg = e.kg, estimated_price = round(e.kg * o.price_per_kg) + o.transport_fee,
    estimated_low = floor(private.price_limit(e.kg, o.price_per_kg, o.transport_fee, -o.weight_limit_percent)) * 100,
    estimated_high = ceil(private.price_limit(e.kg, o.price_per_kg, o.transport_fee, o.weight_limit_percent)) * 100
  from (select round(sum(quantity * estimated_kg), 2) as kg from public.order_items where order_id = p_order) e
  where o.id = p_order
$$;
select private.set_estimate(id) from public.orders;

-- The laundry enters a weight and a photo, never a price.
-- Inside the range the student saw, or below it: billed at the actual weight. Above it: the student decides.
create or replace function public.set_weight(p_order uuid, p_kg numeric, p_photo text) returns void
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
  if round(v_kg * o.price_per_kg) + o.transport_fee <= o.estimated_high then
    perform private.set_price(o.id, v_kg);
  else
    update public.orders set status = 'weight_check' where id = o.id;
    perform private.notify(o.student_id, o.id, 'The price is above your range',
      'The laundry weighed ' || v_kg || ' kg. Look at the photo, then approve it or ask for a re-weigh.');
  end if;
end $$;

revoke execute on function private.price_limit from public, anon, authenticated;
