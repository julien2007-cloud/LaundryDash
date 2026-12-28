-- Students and other customers pay with Paystack: mobile money, bank transfer or card.
-- The paystack function starts a payment and asks Paystack what happened to it. Only mark_paid makes an order paid.

alter table public.app_settings
  -- true shows the real Pay button. Turn it on once the Paystack key is saved in Supabase.
  add column online_payments boolean not null default false;

-- Paystack needs an email for the receipt. Students with a confirmed university email don't have to type one.
alter table public.profiles add column receipt_email text;

-- Makes a payment row, so Paystack's answer can be matched to the order. Only the server calls this.
create function public.start_payment(p_user uuid, p_order uuid, p_channel text, p_email text, p_test boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_email text := nullif(lower(trim(coalesce(p_email, ''))), ''); 
  v_ref text := case when p_test then 'test-ps-' else 'ld-' end || gen_random_uuid(); -- the admin website marks test-… as a test
begin
  if not (select online_payments from public.app_settings) then raise exception 'Payments in the app are not open yet'; end if;
  select * into o from public.orders where id = p_order and student_id = p_user for update;
  if not found then raise exception 'Order not found'; end if;
  if o.status <> 'priced' or o.paid_at is not null or coalesce(o.final_price, 0) <= 0 then raise exception 'There is nothing to pay'; end if;
  if (select count(*) from public.payments where order_id = o.id and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'That is too many tries. Wait an hour, or ask Laundry Dash for help';
  end if;
  v_email := coalesce(v_email, (select receipt_email from public.profiles where id = p_user),
    (select email from public.student_verifications where student_id = p_user and email_verified_at is not null));
  if v_email is null or length(v_email) > 100 or v_email !~ '^[^@\s]+@[a-z0-9-]+(\.[a-z0-9-]+)+$' then raise exception 'Enter an email address for your receipt'; end if;
  if nullif(trim(coalesce(p_email, '')), '') is not null then update public.profiles set receipt_email = v_email where id = p_user; end if;
  insert into public.payments (order_id, amount, channel, reference)
    values (o.id, o.final_price, case p_channel when 'bank_transfer' then 'bank_transfer' else 'mobile_money' end::public.payment_channel, v_ref);
  return jsonb_build_object('reference', v_ref, 'amount', o.final_price, 'currency', 'GHS', 'email', v_email, 'order_number', o.order_number);
end $$;

-- The payments of one order that Paystack has not answered yet, newest first.
create function public.open_payments(p_user uuid, p_order uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'paid', o.paid_at is not null,
    'references', coalesce((select jsonb_agg(jsonb_build_object('reference', x.reference, 'seconds', floor(extract(epoch from now() - x.created_at))) order by x.created_at desc)
      from (select y.reference, y.created_at from public.payments y where y.order_id = p_order and y.status = 'pending'
        and y.created_at > now() - interval '1 day' order by y.created_at desc limit 3) x), '[]'))
  from public.orders o where o.id = p_order and o.student_id = p_user
$$;

create function public.payment_failed(p_reference text) returns void
language sql security definer set search_path = '' as $$ update public.payments set status = 'failed' where reference = p_reference and status = 'pending' $$;

-- get_order keeps its body. The customer's copy also says if a payment has just been started.
alter function public.get_order(uuid) set schema private;
alter function private.get_order(uuid) rename to order_for_app;
create function public.get_order(p_order uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb := private.order_for_app(p_order);
begin
  if r->>'student_id' = auth.uid()::text and r->>'status' = 'priced' then
    r := r || jsonb_build_object('payment_started', exists (select 1 from public.payments
      where order_id = p_order and status = 'pending' and created_at > now() - interval '30 minutes'));
  end if;
  return r;
end $$;

-- ── The admin website: customers, email and the new rules ───────────────────

create or replace function public.admin_students(p_filter text default 'all', p_search text default '', p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q text := lower(trim(coalesce(p_search, ''))); v_phone text;
begin
  perform private.need_admin();
  if q ~ '^[0-9 +]{7,}$' then v_phone := private.phone_key(q); end if;
  return (
    with found as (
      select p.id, p.full_name as name, p.phone, p.created_at, p.is_student, h.name as hall, v.student_number, v.id_type, v.email, v.email_verified_at,
        coalesce(v.status, 'incomplete') as status, v.updated_at,
        (select count(*) from public.orders o where o.student_id = p.id) as orders
      from public.profiles p left join public.student_verifications v on v.student_id = p.id left join public.hostels h on h.id = p.hostel_id
      where p.role = 'student' and (p_filter = 'all' or coalesce(v.status, 'incomplete')::text = p_filter
          or (p_filter = 'non_student' and not p.is_student))
        and (q = '' or strpos(lower(p.full_name), q) > 0 or strpos(lower(coalesce(v.student_number, '')), q) > 0
          or strpos(lower(coalesce(v.email, '')), q) > 0 or strpos(lower(coalesce(h.name, '')), q) > 0 or strpos(p.phone, v_phone) > 0)
    )
    select jsonb_build_object('total', (select count(*) from found),
      'rows', (select coalesce(jsonb_agg(to_jsonb(x) order by x.status = 'pending' desc, x.created_at desc), '[]')
        from (select * from found order by status = 'pending' desc, created_at desc limit least(greatest(p_limit, 1), 1000)) x)));
end $$;

create or replace function public.admin_student(p_student uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.profiles;
begin
  perform private.need_admin();
  select * into p from public.profiles where id = p_student and role = 'student';
  if not found then raise exception 'Customer not found'; end if;
  return jsonb_build_object('id', p.id, 'name', p.full_name, 'phone', p.phone, 'created_at', p.created_at, 'is_student', p.is_student,
    'hall', (select name from public.hostels where id = p.hostel_id),
    'place', (select jsonb_build_object('lat', lat, 'lng', lng) from public.hostels where id = p.hostel_id),
    'verification', (select to_jsonb(v) - 'student_id' from public.student_verifications v where v.student_id = p.id),
    'orders', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]')
      from (select * from private.order_list where student_id = p.id order by created_at desc limit 20) x));
end $$;

alter function public.admin_home() set schema private;
alter function private.admin_home() rename to read_admin_home;
create function public.admin_home() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb := private.read_admin_home(); -- checks the admin's key
begin
  r := jsonb_set(r, '{test_payments}', to_jsonb((select test_payments and not online_payments from public.app_settings))); -- warns only while they work
  r := jsonb_set(r, '{people,students}', to_jsonb((select count(*) from public.profiles where role = 'student' and is_student)));
  return jsonb_set(r, '{people,non_students}', to_jsonb((select count(*) from public.profiles where role = 'student' and not is_student)));
end $$;

create or replace function public.admin_save_settings(p jsonb) returns void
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
    max_pickup_km = coalesce((p->>'max_pickup_km')::int, s.max_pickup_km),
    require_verified_student = coalesce((p->>'require_verified_student')::boolean, s.require_verified_student),
    require_student_email = coalesce((p->>'require_student_email')::boolean, s.require_student_email),
    require_approved_laundry = coalesce((p->>'require_approved_laundry')::boolean, s.require_approved_laundry),
    require_courier_licence = coalesce((p->>'require_courier_licence')::boolean, s.require_courier_licence),
    online_payments = coalesce((p->>'online_payments')::boolean, s.online_payments),
    test_payments = coalesce((p->>'test_payments')::boolean, s.test_payments)
    where s.id;
  select string_agg(n.key || ': ' || (v_old->>n.key) || ' to ' || n.value, ', ' order by n.key) into v_changes
    from public.app_settings s, jsonb_each_text(to_jsonb(s)) n where s.id and n.value is distinct from v_old->>n.key;
  if v_changes is not null then perform private.log_admin('Changed the rules', v_changes); end if;
end $$;

-- Practice payments stop as soon as real ones start.
alter function public.pay_test(uuid, public.payment_channel) set schema private;
revoke execute on function private.pay_test from public, anon, authenticated;
create function public.pay_test(p_order uuid, p_channel public.payment_channel) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select online_payments from public.app_settings) then raise exception 'Test payments are off'; end if;
  perform private.pay_test(p_order, p_channel);
end $$;

-- ── Who may call what ───────────────────────────────────────────────────────

revoke execute on function private.order_for_app, private.read_admin_home from public, anon, authenticated;
revoke execute on function public.start_payment, public.open_payments, public.payment_failed, public.get_order, public.admin_home, public.pay_test from public, anon, authenticated;
grant execute on function public.start_payment, public.open_payments, public.payment_failed to service_role;
grant execute on function public.get_order, public.pay_test to authenticated;
grant execute on function public.admin_home to anon, authenticated; -- it refuses anyone without a founder's key
