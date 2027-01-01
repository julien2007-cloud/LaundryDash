-- Google gives 5,000 free routes with live traffic a month. This counts them, so the app stops asking before that.
-- 150 a day is at most 4,650 a month. Above a limit, the app uses its own road map until the next day.
create table public.route_uses (
  day date not null default (now() at time zone 'utc')::date,
  user_id uuid not null references public.profiles on delete cascade,
  n int not null default 1,
  primary key (day, user_id)
);
alter table public.route_uses enable row level security; -- and no policies: only the server function counts
revoke all on public.route_uses from anon, authenticated;

/** Counts one question to Google. False means today's limit is reached, for this person or for everyone. */
create function public.use_route(p_user uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'utc')::date;
begin
  -- One at a time, so two people can't both take the last one.
  perform pg_advisory_xact_lock(hashtext('use_route'));
  delete from public.route_uses where day < today - 40;
  if (select coalesce(sum(n), 0) from public.route_uses where day = today) >= 150 then return false; end if;
  if (select n from public.route_uses where day = today and user_id = p_user) >= 60 then return false; end if;
  insert into public.route_uses (day, user_id) values (today, p_user)
    on conflict (day, user_id) do update set n = public.route_uses.n + 1;
  return true;
end $$;
revoke execute on function public.use_route from public, anon, authenticated;
grant execute on function public.use_route to service_role;
