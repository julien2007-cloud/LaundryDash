-- Riders add a photo, their Ghana Card, how they travel and an emergency contact before going online.

-- setup_done_at is empty until the setup is complete. Riders made before this file, or by the founders, count as complete.
create type public.vehicle as enum ('motorbike', 'car', 'bicycle', 'foot');
alter table public.riders add column setup_done_at timestamptz, add column vehicle public.vehicle;
update public.riders set setup_done_at = now() where laundry_id is not null;
alter table public.riders add constraint only_set_up_is_online check (not is_online or setup_done_at is not null);

-- Turn on if Ghana's courier licence turns out to cover laundry riders. It asks riders who set up from then on.
alter table public.app_settings add column require_courier_licence boolean not null default false;

create table public.rider_private (
  rider_id uuid primary key references public.riders on delete cascade,
  photo text,
  ghana_card_number text not null default '',
  ghana_card_front text,
  ghana_card_back text,
  licence text,
  insurance text,
  courier_licence text,
  plate_number text not null default '',
  emergency_name text not null default '',
  emergency_phone text not null default '',
  emergency_relation text not null default ''
);
alter table public.rider_private enable row level security;
revoke all on public.rider_private from anon, authenticated; -- read through the functions below only

-- ── Files, at <rider id>/<file> ─────────────────────────────────────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('rider-photos', 'rider-photos', false, 10485760, '{image/jpeg,image/png}'),
  ('rider-documents', 'rider-documents', false, 10485760, '{image/jpeg,image/png}')
on conflict (id) do nothing;

create function private.is_rider_of_mine(p_folder text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.riders where id::text = p_folder and laundry_id = private.my_laundry())
$$;
-- A student sees the rider's face while that rider is on their order.
create function private.rider_on_my_order(p_folder text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.trips t join public.orders o on o.id = t.order_id
    where t.rider_id::text = p_folder and o.student_id = (select auth.uid()) and t.status in ('accepted', 'collected'))
$$;

create policy "rider adds own files" on storage.objects for insert to authenticated
  with check (bucket_id in ('rider-photos', 'rider-documents') and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (select 1 from public.riders where id = (select auth.uid())));
create policy "rider and their laundry see files" on storage.objects for select to authenticated
  using (bucket_id in ('rider-photos', 'rider-documents')
    and ((storage.foldername(name))[1] = (select auth.uid())::text or private.is_rider_of_mine((storage.foldername(name))[1])));
create policy "student sees their rider" on storage.objects for select to authenticated
  using (bucket_id = 'rider-photos' and private.rider_on_my_order((storage.foldername(name))[1]));
create policy "rider removes own files" on storage.objects for delete to authenticated
  using (bucket_id in ('rider-photos', 'rider-documents') and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ── Setup ───────────────────────────────────────────────────────────────────

create function private.rider_missing(p_rider uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    case when p.photo is null then 'photo' end,
    case when coalesce(p.ghana_card_number, '') = '' or p.ghana_card_front is null or p.ghana_card_back is null then 'card' end,
    case when r.vehicle is null or (r.vehicle in ('motorbike', 'car') and (coalesce(p.plate_number, '') = '' or p.licence is null
      or p.insurance is null or (p.courier_licence is null and (select require_courier_licence from public.app_settings)))) then 'travel' end,
    case when '' in (coalesce(p.emergency_name, ''), coalesce(p.emergency_phone, ''), coalesce(p.emergency_relation, '')) then 'emergency' end
  ], null)
  from public.riders r left join public.rider_private p on p.rider_id = r.id where r.id = p_rider
$$;

-- Loads and locks the rider who is asking.
create function private.me_as_rider() returns public.riders
language plpgsql security definer set search_path = '' as $$
declare r public.riders;
begin
  select * into r from public.riders where id = auth.uid() for update;
  if not found then raise exception 'Only riders can do this'; end if;
  insert into public.rider_private (rider_id) values (r.id) on conflict do nothing;
  return r;
end $$;

-- After the setup was complete: tell the laundry, and stop new orders if a part that was there is missing now.
create function private.rider_changed(p_rider public.riders, p_missing text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_rider.setup_done_at is null then return; end if;
  if not private.rider_missing(p_rider.id) <@ p_missing then
    update public.riders set setup_done_at = null, is_online = false where id = p_rider.id;
    perform private.close_offers(p_rider.id);
  end if;
  perform private.notify(private.laundry_owner(p_rider.laundry_id), null, 'A rider changed their details',
    (select full_name from public.profiles where id = p_rider.id) || ' changed their setup. Have a look in My riders.');
end $$;

create function public.rider_setup() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.riders := private.me_as_rider();
begin
  return (select to_jsonb(p) - 'rider_id' || jsonb_build_object('vehicle', r.vehicle, 'done', r.setup_done_at is not null,
    'laundry', (select name from public.laundries where id = r.laundry_id), 'missing', to_jsonb(private.rider_missing(r.id)),
    'courier_required', (select require_courier_licence from public.app_settings))
    from public.rider_private p where p.rider_id = r.id);
end $$;

-- Only the keys that are sent change.
create function public.save_rider_setup(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.riders := private.me_as_rider(); v_old public.rider_private; v_new public.rider_private; v_vehicle public.vehicle;
  v_missing text[] := private.rider_missing(r.id);
begin
  v_vehicle := coalesce((p->>'vehicle')::public.vehicle, r.vehicle);
  select * into v_old from public.rider_private where rider_id = r.id;
  update public.riders set vehicle = v_vehicle where id = r.id;
  update public.rider_private set
    ghana_card_number = left(coalesce(upper(trim(p->>'ghana_card_number')), ghana_card_number), 20),
    plate_number = left(coalesce(upper(trim(p->>'plate_number')), plate_number), 20),
    emergency_name = left(coalesce(trim(p->>'emergency_name'), emergency_name), 100),
    emergency_phone = left(coalesce(trim(p->>'emergency_phone'), emergency_phone), 20),
    emergency_relation = left(coalesce(trim(p->>'emergency_relation'), emergency_relation), 40)
    where rider_id = r.id returning * into v_new;
  if v_new is distinct from v_old or v_vehicle is distinct from r.vehicle then perform private.rider_changed(r, v_missing); end if;
end $$;

-- Returns the file it replaced, so the app can remove it from storage.
create function public.add_rider_file(p_kind text, p_file text) returns text
language plpgsql security definer set search_path = '' as $$
declare r public.riders := private.me_as_rider(); v_old text; v_missing text[] := private.rider_missing(r.id);
begin
  if p_kind not in ('photo', 'ghana_card_front', 'ghana_card_back', 'licence', 'insurance', 'courier_licence') then raise exception 'Unknown file'; end if;
  perform private.check_upload(case p_kind when 'photo' then 'rider-photos' else 'rider-documents' end, r.id, p_file);
  select to_jsonb(p)->>p_kind into v_old from public.rider_private p where p.rider_id = r.id;
  update public.rider_private set
    photo = case p_kind when 'photo' then p_file else photo end,
    ghana_card_front = case p_kind when 'ghana_card_front' then p_file else ghana_card_front end,
    ghana_card_back = case p_kind when 'ghana_card_back' then p_file else ghana_card_back end,
    licence = case p_kind when 'licence' then p_file else licence end,
    insurance = case p_kind when 'insurance' then p_file else insurance end,
    courier_licence = case p_kind when 'courier_licence' then p_file else courier_licence end
    where rider_id = r.id;
  perform private.rider_changed(r, v_missing);
  return nullif(v_old, p_file);
end $$;

create function public.finish_rider_setup() returns void
language plpgsql security definer set search_path = '' as $$
declare r public.riders := private.me_as_rider();
begin
  if r.laundry_id is null then raise exception 'Join your laundry first'; end if;
  if cardinality(private.rider_missing(r.id)) > 0 then raise exception 'Finish every part of your setup first'; end if;
  if r.setup_done_at is not null then return; end if;
  update public.riders set setup_done_at = now() where id = r.id;
  perform private.notify(private.laundry_owner(r.laundry_id), null, 'A rider is ready',
    (select full_name from public.profiles where id = r.id) || ' finished their setup. Check their Ghana Card in My riders.');
end $$;

create or replace function public.set_online(p_online boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.riders;
begin
  select * into r from public.riders where id = auth.uid() for update;
  if not found then raise exception 'Only riders can do this'; end if;
  if p_online and r.laundry_id is null then raise exception 'Join your laundry first'; end if;
  if p_online and r.setup_done_at is null then raise exception 'Finish your setup first'; end if;
  if p_online and r.is_paused then raise exception 'Your laundry has paused new orders for you'; end if;
  update public.riders set is_online = p_online where id = r.id;
end $$;

-- ── Screens ─────────────────────────────────────────────────────────────────

create or replace function public.rider_home() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.riders;
begin
  select * into r from public.riders where id = auth.uid();
  if r.id is not null and r.laundry_id is null then return jsonb_build_object('laundry', null); end if;
  return private.read_rider_home() || jsonb_build_object('is_paused', r.is_paused, 'setup_done', r.setup_done_at is not null);
end $$;

-- The list shows the face and whether the setup is complete.
alter function private.rider_json(public.riders) rename to rider_basics;
create function private.rider_json(r public.riders) returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.rider_basics(r) || jsonb_build_object('setup_done', r.setup_done_at is not null, 'vehicle', r.vehicle,
    'photo', (select photo from public.rider_private where rider_id = r.id))
$$;

-- One rider's page also shows the documents.
alter function public.laundry_rider(uuid) set schema private;
alter function private.laundry_rider(uuid) rename to read_laundry_rider;
create function public.laundry_rider(p_rider uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  -- The inner function returns null for a rider of another laundry, and null || anything stays null.
  select private.read_laundry_rider(p_rider) || jsonb_build_object('details',
    (select to_jsonb(p) - 'rider_id' - 'photo' from public.rider_private p where p.rider_id = p_rider))
$$;

create or replace function public.get_order(p_order uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb := private.read_order(p_order);
begin
  if r->>'student_id' = auth.uid()::text then
    r := r - '{commission_percent,commission_on_transport,commission_amount,laundry_amount}'::text[];
  end if;
  if r->'trip'->>'status' in ('accepted', 'collected') then
    r := jsonb_set(r, '{trip,rider_photo}', coalesce((select to_jsonb(photo) from public.rider_private
      where rider_id = (r->'trip'->>'rider_id')::uuid), 'null'));
  end if;
  return r;
end $$;

-- ── For the founders ────────────────────────────────────────────────────────

-- Links a rider straight away, without a code or the setup.
create or replace function public.make_rider(p_phone text, p_laundry text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_laundry uuid;
begin
  select id into strict v_laundry from public.laundries where name = p_laundry and status <> 'closed';
  update public.profiles set role = 'rider' where phone = private.phone_key(p_phone) returning id into v_user;
  if v_user is null then raise exception 'No account uses %', p_phone; end if;
  if private.active_trips(v_user) > 0 then raise exception 'This rider still has an order'; end if;
  delete from public.student_verifications where student_id = v_user;
  insert into public.riders (id, laundry_id, setup_done_at) values (v_user, v_laundry, now())
    on conflict (id) do update set laundry_id = excluded.laundry_id, is_online = false, is_paused = false, joined_at = now(), setup_done_at = now();
end $$;

-- ── Who may call what ───────────────────────────────────────────────────────

revoke execute on all functions in schema private from public, anon;
revoke execute on function private.rider_missing, private.me_as_rider, private.rider_changed, private.rider_json, private.rider_basics,
  private.read_laundry_rider from authenticated;
grant execute on function private.is_rider_of_mine, private.rider_on_my_order to authenticated;
revoke execute on function public.rider_setup, public.save_rider_setup, public.add_rider_file, public.finish_rider_setup, public.laundry_rider from public, anon;
grant execute on function public.rider_setup, public.save_rider_setup, public.add_rider_file, public.finish_rider_setup, public.laundry_rider to authenticated;
