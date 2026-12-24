-- The founders open the admin website with a private link instead of an account and a password.
-- The website sends the key from the link with every request. Only a fingerprint of the key is kept here.

drop function public.make_admin(text);
drop function public.remove_admin(text);
drop table public.admins;
alter table public.admin_log drop column admin_id; -- the name stays

create table public.admins (
  name text primary key,
  key_hash text not null unique,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
revoke all on public.admins from public, anon, authenticated;

-- The founder whose key came with this request, or null.
create function private.this_admin() returns text
language sql stable security definer set search_path = '' as $$
  select name from public.admins where key_hash =
    encode(sha256(convert_to(nullif(current_setting('request.headers', true), '')::json->>'x-admin-key', 'UTF8')), 'hex')
$$;

create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.this_admin() is not null
$$;

create or replace function private.need_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'This link does not open the admin website'; end if;
end $$;

create or replace function private.log_admin(p_action text, p_about text) returns void
language sql security definer set search_path = '' as $$
  insert into public.admin_log (admin_name, action, about) values (private.this_admin(), p_action, coalesce(p_about, ''))
$$;

drop policy "admins see private files" on storage.objects;
create policy "admins see private files" on storage.objects for select to anon, authenticated
  using (bucket_id in ('student-ids', 'scale-photos', 'laundry-documents', 'rider-photos', 'rider-documents')
    and (select private.is_admin()));

-- ── For the founders, run in the Supabase SQL editor ────────────────────────

-- select new_admin_link('Your name');  -- the link is shown once. Running it again makes a new link and stops the old one.
create function public.new_admin_link(p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_name text := trim(coalesce(p_name, '')); v_key text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if v_name = '' then raise exception 'Write a name, so History can show who changed what'; end if;
  insert into public.admins (name, key_hash) values (v_name, encode(sha256(convert_to(v_key, 'UTF8')), 'hex'))
    on conflict (name) do update set key_hash = excluded.key_hash, created_at = now();
  return 'http://localhost:4000/#key=' || v_key;
end $$;

-- select remove_admin_link('Your name');
create function public.remove_admin_link(p_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.admins where name = trim(p_name);
  if not found then raise exception 'No link has the name %', p_name; end if;
end $$;

create or replace function public.admin_settings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_admin();
  return jsonb_build_object(
    'settings', (select to_jsonb(s) - 'id' from public.app_settings s),
    'items', (select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'category', c.name, 'estimated_kg', i.estimated_kg) order by c.sort_order, i.id)
      from public.clothing_items i join public.clothing_categories c on c.id = i.category_id where i.is_active),
    'admins', (select coalesce(jsonb_agg(jsonb_build_object('name', a.name, 'created_at', a.created_at) order by a.created_at), '[]') from public.admins a));
end $$;

-- ── Who may call what ───────────────────────────────────────────────────────

revoke execute on function private.this_admin, private.need_admin, private.log_admin from public, anon, authenticated;
grant execute on function private.is_admin to anon, authenticated; -- used by the storage rule
revoke execute on function public.new_admin_link, public.remove_admin_link from public, anon, authenticated;
-- The website has no account, so it asks as "anon". Each function still refuses a request without a founder's key.
grant execute on function public.admin_home, public.admin_orders, public.admin_order, public.admin_settle, public.admin_laundries, public.admin_laundry,
  public.admin_review_laundry, public.admin_students, public.admin_student, public.admin_review_student, public.admin_riders, public.admin_rider,
  public.admin_money, public.admin_halls, public.admin_save_hall, public.admin_settings, public.admin_save_settings, public.admin_save_item,
  public.admin_history to anon;
