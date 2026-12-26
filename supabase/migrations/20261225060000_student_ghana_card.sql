-- A student without a student ID can send their Ghana Card instead. The founders check either one the same way.

alter table public.student_verifications
  add column id_type text not null default 'student_id' check (id_type in ('student_id', 'ghana_card'));
comment on column public.student_verifications.student_number is 'The number on the card named in id_type.';

-- The same as before, plus the kind of card chosen at sign-up.
create or replace function private.new_user() returns trigger language plpgsql security definer set search_path = '' as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb); v_hostel uuid; v_laundry uuid;
begin
  if m->>'account_type' = 'rider' then
    insert into public.profiles (id, role, full_name, phone)
      values (new.id, 'rider', left(coalesce(m->>'full_name', ''), 100), coalesce(new.phone, ''));
    insert into public.riders (id) values (new.id);
    return new;
  end if;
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
  insert into public.student_verifications (student_id, student_number, id_type)
    values (new.id, left(coalesce(m->>'student_number', ''), 40), case when m->>'id_type' = 'ghana_card' then 'ghana_card' else 'student_id' end);
  return new;
end $$;

-- The student can change the card, or correct its number, each time they send photos.
-- Without p_type and p_number it works as before, so phones with the older app keep working.
drop function public.submit_student_id(text, text);
create function public.submit_student_id(p_front text, p_back text, p_type text default null, p_number text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.student_verifications; v_type text; v_number text;
begin
  select * into v from public.student_verifications where student_id = auth.uid() for update;
  if not found or v.status not in ('incomplete', 'rejected') then raise exception 'Your ID has already been sent'; end if;
  v_type := coalesce(p_type, v.id_type);
  -- A number belongs to its own card, so changing the card needs a new one.
  v_number := left(trim(coalesce(p_number, case when v_type = v.id_type then v.student_number end, '')), 40);
  if v_type not in ('student_id', 'ghana_card') then raise exception 'Choose your student ID or Ghana Card'; end if;
  if v_type = 'ghana_card' and v_number !~ '^GHA-[0-9]{9}-[0-9]$' then raise exception 'Enter your Ghana Card number, like GHA-000000000-0'; end if;
  if v_number = '' and (p_type is not null or p_number is not null) then raise exception 'Enter your student ID number'; end if;
  if (select count(*) from storage.objects where bucket_id = 'student-ids'
      and name in (p_front, p_back) and (storage.foldername(name))[1] = auth.uid()::text) <> 2 then
    raise exception 'Add both photos first';
  end if;
  update public.student_verifications
    set front_photo = p_front, back_photo = p_back, id_type = v_type, student_number = v_number, status = 'pending', note = null, updated_at = now()
    where student_id = auth.uid();
end $$;
revoke execute on function public.submit_student_id from public, anon;
grant execute on function public.submit_student_id to authenticated;

-- The admin website: the list now says which card it is, and the alert fits both cards. The rest is unchanged.
create or replace function public.admin_students(p_filter text default 'all', p_search text default '', p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q text := lower(trim(coalesce(p_search, ''))); v_phone text;
begin
  perform private.need_admin();
  if q ~ '^[0-9 +]{7,}$' then v_phone := private.phone_key(q); end if;
  return (
    with found as (
      select p.id, p.full_name as name, p.phone, p.created_at, h.name as hall, v.student_number, v.id_type, coalesce(v.status, 'incomplete') as status, v.updated_at,
        (select count(*) from public.orders o where o.student_id = p.id) as orders
      from public.profiles p left join public.student_verifications v on v.student_id = p.id left join public.hostels h on h.id = p.hostel_id
      where p.role = 'student' and (p_filter = 'all' or coalesce(v.status, 'incomplete')::text = p_filter)
        and (q = '' or strpos(lower(p.full_name), q) > 0 or strpos(lower(coalesce(v.student_number, '')), q) > 0
          or strpos(lower(coalesce(h.name, '')), q) > 0 or strpos(p.phone, v_phone) > 0)
    )
    select jsonb_build_object('total', (select count(*) from found),
      'rows', (select coalesce(jsonb_agg(to_jsonb(x) order by x.status = 'pending' desc, x.created_at desc), '[]')
        from (select * from found order by status = 'pending' desc, created_at desc limit least(greatest(p_limit, 1), 1000)) x)));
end $$;

create or replace function public.admin_review_student(p_student uuid, p_approve boolean, p_note text, p_updated_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.student_verifications; v_note text := left(trim(coalesce(p_note, '')), 500); v_name text;
begin
  perform private.need_admin();
  select * into v from public.student_verifications where student_id = p_student for update;
  if not found or v.status <> 'pending' then raise exception 'This student is not waiting for a check'; end if;
  if v.updated_at is distinct from p_updated_at then raise exception 'This student has sent new photos. Reload the page and look at them'; end if;
  if not p_approve and v_note = '' then raise exception 'Write what the student should change'; end if;
  select full_name into v_name from public.profiles where id = p_student;
  update public.student_verifications set status = case when p_approve then 'approved' else 'rejected' end::public.verification_status,
    note = case when p_approve then null else v_note end, updated_at = now() where student_id = p_student;
  if p_approve then
    perform private.notify(p_student, null, 'You are verified', 'You can now order laundry.');
    perform private.log_admin('Approved a student', v_name);
  else
    perform private.notify(p_student, null, case when v.id_type = 'ghana_card' then 'Your Ghana Card needs a change' else 'Your student ID needs a change' end, v_note);
    perform private.log_admin('Asked a student for a change', v_name || ': ' || v_note);
  end if;
end $$;
