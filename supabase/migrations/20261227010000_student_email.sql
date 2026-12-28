-- Students confirm their university email (Outlook) with a 6-digit code. The student-mail function sends it.

alter table public.app_settings
  -- true: a student must confirm their university email before they send their ID. Turn it on once emails work.
  add column require_student_email boolean not null default false,
  add column student_email_domains text[] not null default '{st.ug.edu.gh}' check (cardinality(student_email_domains) > 0);

alter table public.student_verifications
  add column email text,
  add column email_verified_at timestamptz;
-- One account per university email.
create unique index one_account_per_student_email on public.student_verifications (email) where email_verified_at is not null;

-- Every code sent. Only a scrambled copy of the code is kept, and only the functions below read this.
create table public.student_mail_codes (
  id bigint generated always as identity primary key,
  student_id uuid not null references public.profiles on delete cascade,
  email text not null,
  code_hash text not null,
  tries int not null default 0,
  created_at timestamptz not null default now()
);
create index on public.student_mail_codes (student_id, id desc);
create index on public.student_mail_codes (email, created_at);
alter table public.student_mail_codes enable row level security;
revoke all on public.student_mail_codes from anon, authenticated;

create function private.mail_code_hash(p_user uuid, p_code text) returns text language sql immutable set search_path = '' as
$$ select encode(sha256(convert_to(p_user::text || ':' || p_code, 'UTF8')), 'hex') $$;

-- Makes a code. Only the server may call this, because it returns the code that goes in the email.
create function public.start_student_mail(p_user uuid, p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.student_verifications; v_email text := lower(trim(coalesce(p_email, ''))); v_domains text[]; v_code text; v_wait int;
begin
  select x.* into v from public.student_verifications x join public.profiles p on p.id = x.student_id
    where x.student_id = p_user and p.role = 'student' and p.is_student for update of x;
  if not found then raise exception 'Only students confirm a student email'; end if;
  if v.email_verified_at is not null then raise exception 'Your student email is already confirmed'; end if;
  select student_email_domains into v_domains from public.app_settings;
  -- No + in the name: it makes many addresses out of one mailbox.
  if v_email !~ '^[a-z0-9]([a-z0-9._-]{0,62}[a-z0-9])?@[a-z0-9.-]+$' or not split_part(v_email, '@', 2) = any (v_domains) then
    raise exception 'Use your student email, which ends in @%', array_to_string(v_domains, ' or @');
  end if;
  if exists (select 1 from public.student_verifications where email = v_email and email_verified_at is not null) then
    raise exception 'Another account already uses this student email';
  end if;
  select 60 - floor(extract(epoch from now() - max(created_at)))::int into v_wait from public.student_mail_codes where student_id = p_user;
  if v_wait > 0 then raise exception 'Wait % seconds, then ask for a new code', v_wait; end if;
  if (select count(*) from public.student_mail_codes where (student_id = p_user or email = v_email) and created_at > now() - interval '1 day') >= 5 then
    raise exception 'That is 5 codes in one day. Try again tomorrow';
  end if;
  v_code := lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint) % 1000000)::text, 6, '0');
  insert into public.student_mail_codes (student_id, email, code_hash) values (p_user, v_email, private.mail_code_hash(p_user, v_code));
  update public.student_verifications set email = v_email where student_id = p_user;
  return jsonb_build_object('email', v_email, 'code', v_code);
end $$;

-- Takes back a code whose email could not be sent, so the student can ask again straight away.
create function public.undo_student_mail(p_user uuid) returns void language sql security definer set search_path = '' as $$
  delete from public.student_mail_codes where id = (select max(id) from public.student_mail_codes where student_id = p_user)
$$;

-- Returns 'ok', 'wrong', 'expired', 'too_many' or 'taken'. It never raises after a try, because that would undo the count of tries.
create function public.confirm_student_mail(p_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare c public.student_mail_codes;
begin
  perform 1 from public.student_verifications where student_id = auth.uid() for update;
  if not found then raise exception 'Only students confirm a student email'; end if;
  if exists (select 1 from public.student_verifications where student_id = auth.uid() and email_verified_at is not null) then return 'ok'; end if;
  select * into c from public.student_mail_codes where student_id = auth.uid() order by id desc limit 1 for update;
  if not found or c.created_at < now() - interval '15 minutes' then return 'expired'; end if;
  if c.tries >= 5 then return 'too_many'; end if;
  if c.code_hash <> private.mail_code_hash(auth.uid(), regexp_replace(coalesce(p_code, ''), '\D', '', 'g')) then
    update public.student_mail_codes set tries = tries + 1 where id = c.id;
    return 'wrong';
  end if;
  begin
    update public.student_verifications set email = c.email, email_verified_at = now() where student_id = auth.uid();
  exception when unique_violation then return 'taken';
  end;
  return 'ok';
end $$;

-- A student's ID is only sent after the email, while that rule is on. The rest of submit_student_id does not change.
alter function public.submit_student_id(text, text, text, text) set schema private;
alter function private.submit_student_id(text, text, text, text) rename to save_student_id;
create function public.submit_student_id(p_front text, p_back text, p_type text default null, p_number text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select require_student_email from public.app_settings) and exists (select 1 from public.profiles p join public.student_verifications v on v.student_id = p.id
      where p.id = auth.uid() and p.is_student and v.email_verified_at is null) then
    raise exception 'Confirm your student email first';
  end if;
  perform private.save_student_id(p_front, p_back, p_type, p_number);
end $$;

-- ── Who may call what ───────────────────────────────────────────────────────

revoke execute on function private.mail_code_hash, private.save_student_id from public, anon, authenticated;
revoke execute on function public.start_student_mail, public.undo_student_mail, public.confirm_student_mail, public.submit_student_id from public, anon, authenticated;
grant execute on function public.start_student_mail, public.undo_student_mail to service_role;
grant execute on function public.confirm_student_mail, public.submit_student_id to authenticated;
