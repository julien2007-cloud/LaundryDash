-- Laundries set themselves up: price, packages, photos, documents and payout details.
-- Every order also carries a transport fee and the Laundry Dash commission.

create type public.laundry_status as enum ('draft', 'pending', 'active', 'rejected', 'closed');

alter table public.app_settings
  -- What Laundry Dash keeps from every order.
  add column commission_percent numeric(4,2) not null default 8 check (commission_percent between 0 and 50),
  -- true: the commission is taken from the full amount the student pays.
  -- false: only from the washing, so the transport fee goes to the laundry untouched.
  add column commission_on_transport boolean not null default true,
  -- false lets a laundry open as soon as its setup is complete, before a founder has looked at it.
  add column require_approved_laundry boolean not null default true,
  -- The rest are optional: environmental_permit and vat_certificate.
  add column required_documents text[] not null default '{business_registration,operating_permit,fire_certificate,tax_clearance,ghana_card_front,ghana_card_back}';

alter table public.laundries
  add column status public.laundry_status not null default 'active',
  add column address text not null default '',
  -- GhanaPost GPS, like AK-000-0000.
  add column gps_address text not null default '',
  -- For both trips together, in pesewas. Part of the total the student sees.
  add column transport_fee int not null default 0 check (transport_fee between 0 and 50000),
  -- Shown to students. The laundry's open switch decides whether it takes orders.
  add column opens_at time,
  add column closes_at time,
  add column open_days int[] not null default '{1,2,3,4,5,6}' check (open_days <@ '{0,1,2,3,4,5,6}'), -- 0 is Sunday
  alter column lat drop not null,
  alter column lng drop not null,
  alter column price_per_kg drop not null;
-- Laundries made before this file stay active. New ones start as drafts.
alter table public.laundries alter column status set default 'draft';
alter table public.laundries
  add constraint active_is_complete check (status <> 'active' or (lat is not null and lng is not null and price_per_kg is not null)),
  add constraint only_active_is_open check (status = 'active' or not is_open);

-- Kept apart from laundries because students can read that table.
create table public.laundry_private (
  laundry_id uuid primary key references public.laundries on delete cascade,
  -- As written on the Ghana Card.
  owner_name text not null default '',
  -- TIN for a company, Ghana Card number for a person.
  tax_number text not null default '',
  payout_channel public.payment_channel check (payout_channel <> 'other'),
  payout_provider text not null default '',
  payout_name text not null default '',
  payout_number text not null default '',
  -- What the founders want changed.
  note text,
  submitted_at timestamptz,
  reviewed_at timestamptz
);
insert into public.laundry_private (laundry_id) select id from public.laundries;

create table public.laundry_documents (
  laundry_id uuid not null references public.laundries on delete cascade,
  kind text not null check (kind in ('business_registration', 'operating_permit', 'fire_certificate', 'environmental_permit',
    'tax_clearance', 'vat_certificate', 'ghana_card_front', 'ghana_card_back')),
  file text not null unique,
  file_name text not null,
  created_at timestamptz not null default now(),
  primary key (laundry_id, kind)
);

create table public.laundry_photos (
  id bigint generated always as identity primary key,
  laundry_id uuid not null references public.laundries on delete cascade,
  photo text not null unique
);
create index on public.laundry_photos (laundry_id);

-- Services beside wash and fold, which uses the laundry's own price.
create table public.laundry_packages (
  id uuid primary key default gen_random_uuid(),
  laundry_id uuid not null references public.laundries on delete cascade,
  name text not null check (length(name) between 1 and 40),
  price_per_kg int not null check (price_per_kg between 100 and 100000),
  wash_minutes int not null check (wash_minutes between 15 and 2880),
  created_at timestamptz not null default now()
);
create index on public.laundry_packages (laundry_id);

-- price_per_kg already holds the chosen package's price.
alter table public.orders
  add column package_name text not null default 'Wash and fold',
  add column package_id uuid references public.laundry_packages on delete set null,
  add column wash_minutes int,
  add column transport_fee int not null default 0,
  add column commission_percent numeric(4,2) not null default 0,
  add column commission_on_transport boolean not null default true,
  -- Set with final_price: final_price = service_amount + transport_fee = commission_amount + laundry_amount.
  add column service_amount int,
  add column commission_amount int,
  add column laundry_amount int;
update public.orders set service_amount = final_price, commission_amount = 0, laundry_amount = final_price where final_price is not null;

-- ── Who can see what ────────────────────────────────────────────────────────

alter table public.laundry_private enable row level security;
alter table public.laundry_documents enable row level security;
alter table public.laundry_photos enable row level security;
alter table public.laundry_packages enable row level security;
revoke all on public.laundry_private, public.laundry_documents, public.laundry_photos, public.laundry_packages from anon, authenticated;
-- No grants on the four tables: the app reads them through laundry_setup and open_laundries.

drop policy "signed in reads laundries" on public.laundries;
create policy "active laundries and own" on public.laundries for select to authenticated
  using (status = 'active' or owner_id = (select auth.uid()));

-- Students can read their own orders, but the commission is between us and the laundry.
revoke select on public.orders from authenticated;
grant select (id, order_number, student_id, laundry_id, hostel_id, room, status, price_per_kg, weight_limit_percent,
  estimated_kg, estimated_price, count_sent_at, count_confirmed_at, final_kg, final_price, paid_at, wash_started_at,
  wash_ends_at, placed_at, delivered_at, created_at, updated_at, package_name, package_id, wash_minutes, transport_fee, service_amount)
  on public.orders to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('laundry-photos', 'laundry-photos', true, 10485760, '{image/jpeg,image/png}'),
  ('laundry-documents', 'laundry-documents', false, 10485760, '{image/jpeg,image/png,application/pdf}')
on conflict (id) do nothing;

-- Files live at <laundry id>/<file>.
create policy "laundry adds own files" on storage.objects for insert to authenticated
  with check (bucket_id in ('laundry-photos', 'laundry-documents')
    and (storage.foldername(name))[1] = (select private.my_laundry())::text);
create policy "laundry sees own files" on storage.objects for select to authenticated
  using (bucket_id in ('laundry-photos', 'laundry-documents')
    and (storage.foldername(name))[1] = (select private.my_laundry())::text);
create policy "laundry removes own files" on storage.objects for delete to authenticated
  using (bucket_id in ('laundry-photos', 'laundry-documents')
    and (storage.foldername(name))[1] = (select private.my_laundry())::text);

-- The setup screens and the student's list follow changes as they happen.
alter publication supabase_realtime add table public.laundries;

-- ── Accounts ────────────────────────────────────────────────────────────────

-- People sign up as a student or as a laundry. A laundry starts as an empty draft.
create or replace function private.new_user() returns trigger language plpgsql security definer set search_path = '' as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb); v_hostel uuid; v_laundry uuid;
begin
  if m->>'account_type' = 'laundry' then
    insert into public.profiles (id, role, full_name, phone)
      values (new.id, 'laundry', left(coalesce(m->>'full_name', ''), 100), coalesce(new.phone, ''));
    insert into public.laundries (owner_id, name) values (new.id, left(coalesce(m->>'laundry_name', ''), 60)) returning id into v_laundry;
    insert into public.laundry_private (laundry_id, owner_name) values (v_laundry, left(coalesce(m->>'full_name', ''), 100));
    return new;
  end if;
  select id into v_hostel from public.hostels where id::text = m->>'hostel_id';
  insert into public.profiles (id, full_name, phone, hostel_id, room) values (
    new.id, left(coalesce(m->>'full_name', ''), 100), coalesce(new.phone, ''),
    v_hostel, left(coalesce(m->>'room', ''), 30));
  insert into public.student_verifications (student_id, student_number)
    values (new.id, left(coalesce(m->>'student_number', ''), 40));
  return new;
end $$;

-- The app removes the uploaded files first; files can't be deleted from here.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare v_role public.user_role; v_laundry uuid := private.my_laundry();
begin
  select role into v_role from public.profiles where id = auth.uid();
  if v_role is null or v_role = 'rider' then raise exception 'Ask Laundry Dash to close a rider account'; end if;
  if exists (select 1 from public.orders where (student_id = auth.uid() or laundry_id = v_laundry)
      and status not in ('delivered', 'cancelled', 'no_rider')) then
    raise exception 'You can delete your account once your current orders are finished';
  end if;
  if v_laundry is not null then
    delete from public.laundry_private where laundry_id = v_laundry;
    delete from public.laundry_documents where laundry_id = v_laundry;
    delete from public.laundry_photos where laundry_id = v_laundry;
    update public.laundries set status = 'closed', is_open = false where id = v_laundry;
  end if;
  delete from auth.users where id = auth.uid();
end $$;

-- ── Laundry setup ───────────────────────────────────────────────────────────

create function private.need_laundry() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid := private.my_laundry();
begin
  if v is null then raise exception 'Only a laundry can do this'; end if;
  return v;
end $$;

-- The parts of the setup that still need something.
create function private.laundry_missing(p_laundry uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  with need as (
    select kind, kind in ('tax_clearance', 'ghana_card_front', 'ghana_card_back', 'vat_certificate') as is_identity
    from public.app_settings, unnest(required_documents) kind
    where not exists (select 1 from public.laundry_documents d where d.laundry_id = p_laundry and d.kind = kind.kind)
  )
  select array_remove(array[
    case when l.name = '' or l.phone = '' or l.address = '' or l.gps_address = '' or l.lat is null or l.lng is null or l.opens_at is null
      or l.closes_at is null or cardinality(l.open_days) = 0 then 'details' end,
    case when l.price_per_kg is null then 'prices' end,
    case when (select count(*) from public.laundry_photos where laundry_id = l.id) < 4 then 'photos' end,
    case when exists (select 1 from need where not is_identity) then 'documents' end,
    case when p.owner_name = '' or p.tax_number = '' or exists (select 1 from need where is_identity) then 'identity' end,
    case when p.payout_channel is null or p.payout_provider = '' or p.payout_name = '' or p.payout_number = '' then 'payout' end
  ], null)
  from public.laundries l join public.laundry_private p on p.laundry_id = l.id where l.id = p_laundry
$$;

-- What the founders approved must stay what they saw. Any change to it needs approval again.
create function private.needs_new_check(p_laundry uuid) returns void
language sql security definer set search_path = '' as $$
  update public.laundries set status = 'draft', is_open = false where id = p_laundry and status in ('active', 'pending')
$$;

create function public.laundry_setup() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v uuid := private.need_laundry(); s public.app_settings;
begin
  select * into s from public.app_settings;
  return jsonb_build_object(
    'laundry', (select to_jsonb(l) from public.laundries l where l.id = v),
    'private', (select to_jsonb(p) from public.laundry_private p where p.laundry_id = v),
    'documents', (select coalesce(jsonb_object_agg(kind, file_name), '{}') from public.laundry_documents where laundry_id = v),
    'photos', (select coalesce(jsonb_agg(photo order by id), '[]') from public.laundry_photos where laundry_id = v),
    'packages', (select coalesce(jsonb_agg(to_jsonb(k) - 'laundry_id' - 'created_at' order by k.created_at), '[]') from public.laundry_packages k where k.laundry_id = v),
    'required_documents', to_jsonb(s.required_documents),
    'missing', to_jsonb(private.laundry_missing(v)),
    'commission_percent', s.commission_percent,
    'commission_on_transport', s.commission_on_transport);
end $$;

-- What students see. Only the keys that are sent change.
create function public.save_laundry(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.need_laundry();
begin
  if p ? 'name' and trim(p->>'name') = '' then raise exception 'Enter the name of your laundry'; end if;
  if (p->>'price_per_kg')::int not between 100 and 100000 then raise exception 'Enter a price between GH₵1 and GH₵1,000 per kg'; end if;
  if (p->>'transport_fee')::int not between 0 and 50000 then raise exception 'Enter a transport fee up to GH₵500'; end if;
  if (p->>'wash_minutes')::int not between 15 and 2880 then raise exception 'Enter a washing time up to 48 hours'; end if;
  if (p->>'lat')::float8 not between -90 and 90 or (p->>'lng')::float8 not between -180 and 180 then raise exception 'That location is not valid'; end if;
  update public.laundries set
    name = left(coalesce(trim(p->>'name'), name), 60),
    phone = left(coalesce(trim(p->>'phone'), phone), 20),
    address = left(coalesce(trim(p->>'address'), address), 200),
    gps_address = left(coalesce(upper(trim(p->>'gps_address')), gps_address), 20),
    lat = coalesce((p->>'lat')::float8, lat),
    lng = coalesce((p->>'lng')::float8, lng),
    price_per_kg = coalesce((p->>'price_per_kg')::int, price_per_kg),
    transport_fee = coalesce((p->>'transport_fee')::int, transport_fee),
    wash_minutes = coalesce((p->>'wash_minutes')::int, wash_minutes),
    opens_at = coalesce((p->>'opens_at')::time, opens_at),
    closes_at = coalesce((p->>'closes_at')::time, closes_at),
    open_days = case when jsonb_typeof(p->'open_days') = 'array'
      then array(select distinct d::int from jsonb_array_elements_text(p->'open_days') d order by 1) else open_days end
    where id = v;
end $$;

create function public.save_laundry_private(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.need_laundry(); v_old public.laundry_private; v_new public.laundry_private;
begin
  select * into v_old from public.laundry_private where laundry_id = v for update;
  update public.laundry_private set
    owner_name = left(coalesce(trim(p->>'owner_name'), owner_name), 100),
    tax_number = left(coalesce(trim(p->>'tax_number'), tax_number), 40),
    payout_channel = coalesce((p->>'payout_channel')::public.payment_channel, payout_channel),
    payout_provider = left(coalesce(trim(p->>'payout_provider'), payout_provider), 60),
    payout_name = left(coalesce(trim(p->>'payout_name'), payout_name), 100),
    payout_number = left(coalesce(trim(p->>'payout_number'), payout_number), 40)
    where laundry_id = v returning * into v_new;
  if v_new is distinct from v_old then perform private.needs_new_check(v); end if;
end $$;

-- p_id null adds a package. Orders keep their own copy, so a change never touches them.
create function public.save_package(p_id uuid, p_name text, p_price_per_kg int, p_wash_minutes int) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.need_laundry(); v_name text := left(trim(coalesce(p_name, '')), 40);
begin
  if v_name = '' then raise exception 'Give the package a name'; end if;
  if p_price_per_kg is null or p_price_per_kg not between 100 and 100000 then raise exception 'Enter a price between GH₵1 and GH₵1,000 per kg'; end if;
  if p_wash_minutes is null or p_wash_minutes not between 15 and 2880 then raise exception 'Enter a washing time up to 48 hours'; end if;
  if p_id is null then
    if (select count(*) from public.laundry_packages where laundry_id = v) >= 10 then raise exception 'You can have up to 10 packages'; end if;
    insert into public.laundry_packages (laundry_id, name, price_per_kg, wash_minutes)
      values (v, v_name, p_price_per_kg, p_wash_minutes);
  else
    update public.laundry_packages set name = v_name, price_per_kg = p_price_per_kg, wash_minutes = p_wash_minutes where id = p_id and laundry_id = v;
    if not found then raise exception 'Package not found'; end if;
  end if;
end $$;

create function public.remove_package(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.laundry_packages where id = p_id and laundry_id = private.need_laundry()
$$;

create function private.check_upload(p_bucket text, p_laundry uuid, p_file text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from storage.objects where bucket_id = p_bucket and name = p_file
      and (storage.foldername(name))[1] = p_laundry::text) then
    raise exception 'The file did not upload. Please try again';
  end if;
end $$;

create function public.add_laundry_photo(p_photo text) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.need_laundry();
begin
  perform private.check_upload('laundry-photos', v, p_photo);
  perform 1 from public.laundries where id = v for update; -- two uploads at once can't pass the limit
  if (select count(*) from public.laundry_photos where laundry_id = v) >= 5 then raise exception 'You can show 5 photos. Remove one first'; end if;
  insert into public.laundry_photos (laundry_id, photo) values (v, p_photo);
end $$;

create function public.remove_laundry_photo(p_photo text) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.need_laundry();
begin
  perform 1 from public.laundries where id = v for update;
  if (select status from public.laundries where id = v) in ('active', 'pending')
      and (select count(*) from public.laundry_photos where laundry_id = v) <= 4 then
    raise exception 'Students need at least 4 photos. Add a new one first';
  end if;
  delete from public.laundry_photos where laundry_id = v and photo = p_photo;
end $$;

-- Returns the file it replaced, so the app can remove it from storage.
create function public.add_laundry_document(p_kind text, p_file text, p_file_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.need_laundry(); v_old text;
begin
  perform private.check_upload('laundry-documents', v, p_file);
  select file into v_old from public.laundry_documents where laundry_id = v and kind = p_kind;
  insert into public.laundry_documents (laundry_id, kind, file, file_name) values (v, p_kind, p_file, left(p_file_name, 120))
    on conflict (laundry_id, kind) do update set file = excluded.file, file_name = excluded.file_name, created_at = now();
  perform private.needs_new_check(v);
  return v_old;
end $$;

create function public.submit_laundry() returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.need_laundry(); v_check boolean;
begin
  if cardinality(private.laundry_missing(v)) > 0 then raise exception 'Finish every part of your setup first'; end if;
  select require_approved_laundry into v_check from public.app_settings;
  update public.laundries set status = case when v_check then 'pending' else 'active' end::public.laundry_status
    where id = v and status in ('draft', 'rejected');
  if not found then raise exception 'Your setup has already been sent'; end if;
  update public.laundry_private set submitted_at = now(), note = null where laundry_id = v;
end $$;

drop function public.update_laundry(boolean, int, int);
create function public.open_laundry(p_open boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.need_laundry();
begin
  if p_open and (select status from public.laundries where id = v) <> 'active' then
    raise exception 'You can open once Laundry Dash has approved your laundry';
  end if;
  update public.laundries set is_open = p_open where id = v;
end $$;

-- ── Ordering ────────────────────────────────────────────────────────────────

drop function public.open_laundries();
create function public.open_laundries()
returns table (id uuid, name text, price_per_kg int, wash_minutes int, transport_fee int, riders_online int,
  lat double precision, lng double precision, address text, gps_address text, opens_at time, closes_at time, open_days int[],
  photos jsonb, packages jsonb)
language sql stable security definer set search_path = '' as $$
  select l.id, l.name, l.price_per_kg, l.wash_minutes, l.transport_fee,
    (select count(*)::int from public.riders r where r.laundry_id = l.id and r.is_online), l.lat, l.lng,
    l.address, l.gps_address, l.opens_at, l.closes_at, l.open_days,
    (select coalesce(jsonb_agg(f.photo order by f.id), '[]') from public.laundry_photos f where f.laundry_id = l.id),
    (select coalesce(jsonb_agg(to_jsonb(k) - 'laundry_id' - 'created_at' order by k.created_at), '[]')
      from public.laundry_packages k where k.laundry_id = l.id)
  from public.laundries l where l.is_open and l.status = 'active' and auth.uid() is not null
  order by 6 desc, l.price_per_kg, l.name
$$;

-- p_items: [{"item_id": 1, "quantity": 4}, ...]. p_package null is wash and fold.
-- The two prices are what the student saw. If one has changed, they must look again.
drop function public.place_order(uuid, jsonb, int);
create function public.place_order(p_laundry uuid, p_items jsonb, p_price_per_kg int, p_transport_fee int, p_package uuid default null) returns uuid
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
  if p.hostel_id is null then raise exception 'Add your hostel first'; end if;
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

create or replace function private.set_estimate(p_order uuid) returns void
language sql security definer set search_path = '' as $$
  update public.orders o set estimated_kg = e.kg, estimated_price = round(e.kg * o.price_per_kg) + o.transport_fee
  from (select round(sum(quantity * estimated_kg), 2) as kg from public.order_items where order_id = p_order) e
  where o.id = p_order
$$;

create or replace function private.set_price(p_order uuid, p_kg numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_service int; v_total int; v_commission int;
begin
  select * into o from public.orders where id = p_order for update;
  v_service := round(p_kg * o.price_per_kg);
  v_total := v_service + o.transport_fee;
  v_commission := round(case when o.commission_on_transport then v_total else v_service end * o.commission_percent / 100);
  update public.orders set status = 'priced', final_kg = p_kg, final_price = v_total, service_amount = v_service,
    commission_amount = v_commission, laundry_amount = v_total - v_commission
    where id = o.id returning * into o;
  perform private.notify(o.student_id, o.id, 'Your price is ' || private.money(o.final_price),
    'Your clothes weigh ' || o.final_kg || ' kg. Pay now so washing can start.');
end $$;

create or replace function public.start_wash(p_order uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  o := private.my_laundry_order(p_order);
  if o.status <> 'priced' then raise exception 'This order can not be washed now'; end if;
  if o.paid_at is null then raise exception 'The student has not paid yet'; end if;
  update public.orders set status = 'washing', wash_started_at = now(),
    wash_ends_at = now() + make_interval(mins => coalesce(o.wash_minutes, (select wash_minutes from public.laundries where id = o.laundry_id)))
    where id = o.id;
  perform private.notify(o.student_id, o.id, 'Washing has started', 'Follow the countdown in the app.');
end $$;

-- get_order keeps its body; the student's copy leaves out the commission.
alter function public.get_order(uuid) set schema private;
alter function private.get_order(uuid) rename to read_order;
create function public.get_order(p_order uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb := private.read_order(p_order);
begin
  if r->>'student_id' = auth.uid()::text then
    r := r - '{commission_percent,commission_on_transport,commission_amount,laundry_amount}'::text[];
  end if;
  return r;
end $$;

-- ── For the founders, run in the Supabase SQL editor ────────────────────────

-- select * from laundry_applications;
-- Laundries waiting for approval. Their files are in Storage: laundry-documents and laundry-photos, folder = id.
create view public.laundry_applications with (security_invoker = true) as
  select l.id, l.name, l.status, p.submitted_at, pr.phone as sign_in_phone, l.phone, l.address, l.gps_address, l.lat, l.lng,
    p.owner_name, p.tax_number,
    p.payout_channel, p.payout_provider, p.payout_name, p.payout_number,
    (select jsonb_object_agg(d.kind, d.file) from public.laundry_documents d where d.laundry_id = l.id) as documents
  from public.laundries l join public.laundry_private p on p.laundry_id = l.id left join public.profiles pr on pr.id = l.owner_id
  where l.status = 'pending' order by p.submitted_at;

create function private.review_laundry(p_phone text, p_status public.laundry_status, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_owner uuid;
begin
  update public.laundries l set status = p_status from public.profiles p
    where p.id = l.owner_id and p.phone = private.phone_key(p_phone) and l.status = 'pending' returning l.id, l.owner_id into v_id, v_owner;
  if v_id is null then raise exception 'No laundry with the number % is waiting for approval', p_phone; end if;
  update public.laundry_private set note = p_note, reviewed_at = now() where laundry_id = v_id;
  return v_owner;
end $$;

-- select approve_laundry('020 000 0150');
create function public.approve_laundry(p_phone text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.notify(private.review_laundry(p_phone, 'active', null), null, 'Your laundry is approved', 'Open the app and switch to open to take orders.');
end $$;

-- select reject_laundry('020 000 0150', 'The tax document is not readable.');
create function public.reject_laundry(p_phone text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.notify(private.review_laundry(p_phone, 'rejected', p_note), null, 'Your laundry needs a change', p_note);
end $$;

-- Makes an active laundry straight away, without the setup steps. The account may already have a draft.
create or replace function public.make_laundry(p_phone text, p_name text, p_lat double precision, p_lng double precision, p_price_per_kg int) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_id uuid;
begin
  update public.profiles set role = 'laundry' where phone = private.phone_key(p_phone) returning id into v_user;
  if v_user is null then raise exception 'No account uses %', p_phone; end if;
  delete from public.student_verifications where student_id = v_user;
  insert into public.laundries (owner_id, name, lat, lng, price_per_kg, status) values (v_user, p_name, p_lat, p_lng, p_price_per_kg, 'active')
    on conflict (owner_id) do update set name = excluded.name, lat = excluded.lat, lng = excluded.lng,
      price_per_kg = excluded.price_per_kg, status = 'active' returning id into v_id;
  insert into public.laundry_private (laundry_id) values (v_id) on conflict do nothing;
  return v_id;
end $$;

-- As before, but a closed laundry's name can be used again.
create or replace function public.make_rider(p_phone text, p_laundry text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_laundry uuid;
begin
  select id into strict v_laundry from public.laundries where name = p_laundry and status <> 'closed';
  update public.profiles set role = 'rider' where phone = private.phone_key(p_phone) returning id into v_user;
  if v_user is null then raise exception 'No account uses %', p_phone; end if;
  delete from public.student_verifications where student_id = v_user;
  insert into public.riders (id, laundry_id) values (v_user, v_laundry) on conflict (id) do update set laundry_id = excluded.laundry_id;
end $$;

-- select * from laundry_earnings;
-- What each laundry is owed from paid orders, and what Laundry Dash keeps. In pesewas.
create view public.laundry_earnings with (security_invoker = true) as
  select l.name, date_trunc('month', o.paid_at)::date as month, count(*) as paid_orders, sum(o.final_price) as students_paid,
    sum(o.commission_amount) as commission, sum(o.laundry_amount) as laundry_gets
  from public.orders o join public.laundries l on l.id = o.laundry_id
  where o.paid_at is not null group by 1, 2 order by 2 desc, 1;

-- ── Who may call what ───────────────────────────────────────────────────────

revoke all on public.laundry_applications, public.laundry_earnings from anon, authenticated;
revoke execute on all functions in schema private from public, anon;
revoke execute on function private.need_laundry, private.laundry_missing, private.needs_new_check, private.check_upload,
  private.review_laundry, private.read_order from authenticated;
revoke execute on function public.approve_laundry, public.reject_laundry from public, anon, authenticated;
revoke execute on function public.laundry_setup, public.save_laundry, public.save_laundry_private, public.save_package,
  public.remove_package, public.add_laundry_photo, public.remove_laundry_photo, public.add_laundry_document, public.submit_laundry, public.open_laundry,
  public.open_laundries, public.place_order, public.get_order from public, anon;
grant execute on function public.laundry_setup, public.save_laundry, public.save_laundry_private, public.save_package,
  public.remove_package, public.add_laundry_photo, public.remove_laundry_photo, public.add_laundry_document, public.submit_laundry, public.open_laundry,
  public.open_laundries, public.place_order, public.get_order to authenticated;
