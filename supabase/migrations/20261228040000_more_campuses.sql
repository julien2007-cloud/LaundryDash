-- Laundry Express also serves UPSA and GIMPA. Each hall belongs to a campus, and people choose the campus first.
alter table public.hostels add column campus text check (length(campus) between 2 and 60);
update public.hostels set campus = 'University of Ghana' where not is_private;
alter table public.hostels alter column campus set default 'University of Ghana';
-- Someone's own address belongs to no campus.
create function private.no_campus() returns trigger language plpgsql set search_path = '' as $$
begin
  new.campus := null;
  return new;
end $$;
create trigger no_campus before insert or update on public.hostels for each row when (new.is_private) execute function private.no_campus();
alter table public.hostels add constraint hall_has_campus check (is_private or campus is not null);

-- The same as before, with the campus. Without one, a hall keeps the campus it has.
drop function public.admin_save_hall(uuid, text, double precision, double precision, boolean);
create function public.admin_save_hall(p_id uuid, p_name text, p_lat double precision, p_lng double precision, p_active boolean, p_campus text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text := left(trim(coalesce(p_name, '')), 80); v_campus text := nullif(left(trim(regexp_replace(coalesce(p_campus, ''), '\s+', ' ', 'g')), 60), '');
begin
  perform private.need_admin();
  if v_name = '' then raise exception 'Enter the name of the hall'; end if;
  if length(v_campus) < 2 then raise exception 'Enter the name of the campus'; end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then raise exception 'Enter where the hall is on the map'; end if;
  if exists (select 1 from public.hostels where lower(name) = lower(v_name) and id is distinct from p_id and not is_private) then raise exception 'There is already a hall called %', v_name; end if;
  -- "upsa" and "UPSA" are one campus.
  v_campus := coalesce((select campus from public.hostels where lower(campus) = lower(v_campus) limit 1), v_campus);
  if p_id is null then
    insert into public.hostels (name, lat, lng, is_active, campus) values (v_name, p_lat, p_lng, coalesce(p_active, true), coalesce(v_campus, 'University of Ghana'));
  else
    update public.hostels set name = v_name, lat = p_lat, lng = p_lng, is_active = coalesce(p_active, is_active), campus = coalesce(v_campus, campus) where id = p_id and not is_private;
    if not found then raise exception 'Hall not found'; end if;
  end if;
  perform private.log_admin(case when p_id is null then 'Added a hall' else 'Changed a hall' end, v_name || case when p_active then '' else ' (hidden)' end);
end $$;
revoke execute on function private.no_campus from public, anon, authenticated;
revoke execute on function public.admin_save_hall from public;
grant execute on function public.admin_save_hall to anon, authenticated;

-- ── The new halls and hostels ───────────────────────────────────────────────

-- Places: Google Maps, 28 December 2026. Hostel A and the Matthew Opoku Prempeh Hostel share the one place Google shows
-- for "UPSA Hostel". GIMPA does not publish hostel names, so these are the two blocks Google lists as hostels there.
-- Founders can correct, hide or add any of them under Halls on the admin website.
insert into public.hostels (name, lat, lng, campus)
select v.name, v.lat, v.lng, v.campus from (values
  ('UPSA Hostel A', 5.65893, -0.17142, 'UPSA'),
  ('Matthew Opoku Prempeh Hostel (UPSA Hostel B)', 5.65893, -0.17142, 'UPSA'),
  ('Amon Kotei Hostel (UPSA Hostel C)', 5.65703, -0.16763, 'UPSA'),
  ('Ben Debi Hostel', 5.65998, -0.16270, 'UPSA'),
  ('CampusAnnex Hostel', 5.66221, -0.16454, 'UPSA'),
  ('DTI Joy Hostel', 5.65653, -0.16373, 'UPSA'),
  ('Goodwill Plaza Hostel', 5.65773, -0.16499, 'UPSA'),
  ('Green Hostel', 5.66343, -0.16601, 'UPSA'),
  ('Heaven''s Gate Hostel', 5.65706, -0.16344, 'UPSA'),
  ('Hinrichs Hostel', 5.66396, -0.16690, 'UPSA'),
  ('Makassela Hostel', 5.65667, -0.16461, 'UPSA'),
  ('Prestige Hostel', 5.65938, -0.16725, 'UPSA'),
  ('GIMPA Tachie Menson Block', 5.63490, -0.19873, 'GIMPA'),
  ('GIMPA UN Block', 5.63511, -0.20075, 'GIMPA')
) as v (name, lat, lng, campus)
where not exists (select 1 from public.hostels h where lower(h.name) = lower(v.name) and not h.is_private);

-- Student emails of the two new schools. Both open in Gmail; the University of Ghana's opens in Outlook.
alter table public.app_settings alter column student_email_domains set default '{st.ug.edu.gh,upsamail.edu.gh,st.gimpa.edu.gh}';
update public.app_settings set student_email_domains = student_email_domains
  || array(select d from unnest('{upsamail.edu.gh,st.gimpa.edu.gh}'::text[]) d where d <> all (student_email_domains));
