-- Chat between a student and the rider on their order. Each trip has its own chat, so a different
-- rider bringing the clothes back never sees what was said to the first one.
create table public.messages (
  id bigint generated always as identity primary key,
  trip_id uuid not null references public.trips on delete cascade,
  -- A person's messages go when they delete their account.
  sender_id uuid not null references public.profiles on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.messages (trip_id, id);
create index on public.messages (sender_id, created_at);

create function private.in_chat(p_trip uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.trips t join public.orders o on o.id = t.order_id
    where t.id = p_trip and (t.rider_id = (select auth.uid()) or o.student_id = (select auth.uid())))
$$;

-- The app reads chats through get_chat. This rule is what lets live updates reach only the two people in the chat.
alter table public.messages enable row level security;
revoke all on public.messages from anon, authenticated;
grant select on public.messages to authenticated;
create policy "the two people in the chat" on public.messages for select to authenticated using (private.in_chat(trip_id));
alter publication supabase_realtime add table public.messages;

-- A chat is open from when the rider accepts until the trip ends. After that it can only be read.
create function public.send_message(p_trip uuid, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.trips; o public.orders;
  v_me uuid := auth.uid();
  v_name text;
  v_body text := regexp_replace(coalesce(p_body, ''), '^\s+|\s+$', '', 'g');
begin
  if not private.in_chat(p_trip) then raise exception 'Chat not found'; end if;
  select * into t from public.trips where id = p_trip;
  select * into o from public.orders where id = t.order_id;
  if t.status not in ('accepted', 'collected') then raise exception 'This trip is over, so the chat is closed'; end if;
  if v_body = '' then raise exception 'Write a message first'; end if;
  if char_length(v_body) > 500 then raise exception 'Keep your message under 500 characters'; end if;
  if (select count(*) from public.messages where sender_id = v_me and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'Wait a moment before you send more messages';
  end if;
  insert into public.messages (trip_id, sender_id, body) values (t.id, v_me, v_body);
  select full_name into v_name from public.profiles where id = v_me;
  if v_me = t.rider_id then
    perform private.notify(o.student_id, o.id, v_name || ', your rider', v_body);
  else
    perform private.notify(t.rider_id, o.id, v_name || ', order ' || o.order_number, v_body);
  end if;
end $$;

-- p_seen is true while the chat is on the screen, and marks the other person's messages as read.
create function public.get_chat(p_trip uuid, p_seen boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.trips; o public.orders; v_me uuid := auth.uid(); v_open boolean; v_rider boolean;
begin
  if not private.in_chat(p_trip) then raise exception 'Chat not found'; end if;
  select * into t from public.trips where id = p_trip;
  select * into o from public.orders where id = t.order_id;
  v_open := t.status in ('accepted', 'collected');
  v_rider := v_me = t.rider_id;
  if p_seen then
    update public.messages set read_at = now() where trip_id = t.id and sender_id <> v_me and read_at is null;
  end if;
  return jsonb_build_object('order_number', o.order_number, 'open', v_open, 'with_rider', not v_rider,
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'mine', m.sender_id = v_me, 'body', m.body,
        'at', m.created_at, 'seen', m.read_at is not null) order by m.id), '[]')
      from (select * from public.messages where trip_id = t.id order by id desc limit 200) m))
    -- Phone numbers are shared only during the trip, as on the order screen.
    || coalesce((select jsonb_build_object('name', p.full_name, 'phone', case when v_open then p.phone end,
        'photo', case when v_open and not v_rider then (select r.photo from public.rider_private r where r.rider_id = p.id) end)
      from public.profiles p where p.id = case when v_rider then o.student_id else t.rider_id end),
      '{"name": null, "phone": null, "photo": null}');
end $$;

-- Open chats with messages this person has not read yet.
create function public.unread_chats() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.order_number), '[]') from (
    select t.id as trip_id, o.id as order_id, o.order_number, p.full_name as name, count(*)::int as unread
    from public.trips t
      join public.orders o on o.id = t.order_id
      join public.messages m on m.trip_id = t.id and m.sender_id <> auth.uid() and m.read_at is null
      join public.profiles p on p.id = m.sender_id
    where t.status in ('accepted', 'collected') and (t.rider_id = auth.uid() or o.student_id = auth.uid())
    group by t.id, o.id, p.full_name) x
$$;

revoke execute on function private.in_chat, public.send_message, public.get_chat, public.unread_chats from public, anon;
grant execute on function private.in_chat, public.send_message, public.get_chat, public.unread_chats to authenticated;
