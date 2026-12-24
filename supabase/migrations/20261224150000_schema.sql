-- Laundry Dash: tables, access rules and live updates.
-- Money is whole pesewas. Phones never write to orders directly; they call the
-- functions in the next migration.

create extension if not exists pg_cron;
create extension if not exists pg_net;

create type public.user_role as enum ('student', 'rider', 'laundry');
create type public.verification_status as enum ('incomplete', 'pending', 'approved', 'rejected');
create type public.order_status as enum (
  'requested', 'no_rider', 'placed', 'picked_up', 'at_laundry', 'weight_check',
  'reweigh', 'disputed', 'priced', 'washing', 'ready', 'returning', 'delivered', 'cancelled');
create type public.trip_kind as enum ('pickup', 'return');
create type public.trip_status as enum ('offering', 'accepted', 'collected', 'done', 'no_rider', 'cancelled');
create type public.offer_answer as enum ('pending', 'accepted', 'declined', 'expired', 'closed');
create type public.payment_status as enum ('pending', 'paid', 'failed', 'duplicate');
create type public.payment_channel as enum ('mobile_money', 'bank_transfer', 'other');

-- One row. Change these in the Supabase dashboard; no app release needed.
create table public.app_settings (
  id boolean primary key default true check (id),
  -- How far a laundry's weight may go above our estimate before the student must approve it.
  weight_limit_percent int not null default 15 check (weight_limit_percent between 0 and 200),
  -- false lets students order before a founder has approved their ID.
  require_verified_student boolean not null default true,
  -- true lets the app mark orders paid without taking money. Never true in production.
  test_payments boolean not null default false,
  offer_seconds int not null default 60 check (offer_seconds between 10 and 600),
  max_trips_per_rider int not null default 2 check (max_trips_per_rider between 1 and 10)
);
insert into public.app_settings default values;

create table public.hostels (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  lat double precision not null,
  lng double precision not null,
  is_active boolean not null default true
);

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  role public.user_role not null default 'student',
  full_name text not null default '',
  -- The sign-in number, in the form 233200000142.
  phone text not null default '',
  hostel_id uuid references public.hostels,
  room text not null default '',
  push_token text,
  created_at timestamptz not null default now()
);

create table public.student_verifications (
  student_id uuid primary key references public.profiles on delete cascade,
  student_number text not null,
  front_photo text,
  back_photo text,
  status public.verification_status not null default 'incomplete',
  note text,
  updated_at timestamptz not null default now()
);

create table public.laundries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid unique references public.profiles on delete set null,
  name text not null,
  phone text not null default '',
  lat double precision not null,
  lng double precision not null,
  is_open boolean not null default false,
  price_per_kg int not null check (price_per_kg between 100 and 100000),
  wash_minutes int not null default 300 check (wash_minutes between 15 and 2880)
);

create table public.riders (
  id uuid primary key references public.profiles on delete cascade,
  laundry_id uuid not null references public.laundries on delete cascade,
  is_online boolean not null default false
);
create index on public.riders (laundry_id);

create table public.clothing_categories (
  id int primary key,
  name text not null,
  sort_order int not null
);
insert into public.clothing_categories (id, name, sort_order) values
  (1, 'Tops', 1),
  (2, 'Heavy Tops & Hoodies', 2),
  (3, 'Bottoms', 3),
  (4, 'Underwear & Socks', 4),
  (5, 'Activewear & Loungewear', 5),
  (6, 'Towels & Bath Linens', 6),
  (7, 'Sheets & Pillowcases', 7),
  (8, 'Comforters & Blankets', 8),
  (9, 'Delicates & Special Care', 9),
  (10, 'Outerwear & Jackets', 10);

-- What one of each item usually weighs. Starting values are estimates: weigh a few real
-- items and correct them here. A change only affects new orders.
create table public.clothing_items (
  id int primary key,
  category_id int not null references public.clothing_categories,
  name text not null,
  estimated_kg numeric(5,3) not null check (estimated_kg > 0),
  is_active boolean not null default true
);
insert into public.clothing_items (id, category_id, name, estimated_kg) values
  (1, 1, 'T-shirt', 0.2),
  (2, 1, 'Polo', 0.25),
  (3, 1, 'Shirt', 0.25),
  (4, 1, 'Blouse', 0.2),
  (5, 1, 'Tank', 0.12),
  (6, 1, 'Light knit', 0.3),
  (7, 2, 'Hoodie', 0.6),
  (8, 2, 'Sweatshirt', 0.5),
  (9, 2, 'Cardigan', 0.5),
  (10, 2, 'Fleece pullover', 0.5),
  (11, 3, 'Jeans', 0.7),
  (12, 3, 'Trousers', 0.45),
  (13, 3, 'Chinos', 0.45),
  (14, 3, 'Shorts', 0.3),
  (15, 3, 'Skirt', 0.3),
  (16, 3, 'Leggings', 0.2),
  (17, 4, 'Boxers', 0.08),
  (18, 4, 'Briefs', 0.06),
  (19, 4, 'Panties', 0.04),
  (20, 4, 'Pair of socks', 0.06),
  (21, 5, 'Gym set', 0.35),
  (22, 5, 'Joggers', 0.45),
  (23, 5, 'Pajamas', 0.4),
  (24, 5, 'Robe', 0.9),
  (25, 6, 'Bath towel', 0.6),
  (26, 6, 'Hand towel', 0.2),
  (27, 6, 'Washcloth', 0.06),
  (28, 7, 'Fitted sheet', 0.6),
  (29, 7, 'Flat sheet', 0.6),
  (30, 7, 'Pillowcase', 0.12),
  (31, 7, 'Duvet cover', 1.0),
  (32, 8, 'Quilt', 1.5),
  (33, 8, 'Heavy blanket', 2.0),
  (34, 8, 'Duvet with fill', 2.0),
  (35, 9, 'Bra', 0.08),
  (36, 9, 'Lace item', 0.08),
  (37, 9, 'Silk or knit item', 0.2),
  (38, 9, 'Uniform with trim', 0.6),
  (39, 10, 'Windbreaker', 0.35),
  (40, 10, 'Denim jacket', 0.8),
  (41, 10, 'Washable coat', 1.3);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number int generated always as identity (start with 482) unique,
  student_id uuid references public.profiles on delete set null,
  laundry_id uuid not null references public.laundries,
  hostel_id uuid not null references public.hostels,
  room text not null default '',
  status public.order_status not null default 'requested',
  -- Copied when the order is sent, so later changes can't touch this order.
  price_per_kg int not null,
  weight_limit_percent int not null,
  -- From the clothes list and our item weights. Recalculated if the rider corrects the count.
  estimated_kg numeric(6,2) not null default 0,
  estimated_price int not null default 0,
  -- Set when the student agrees with the rider's count. The list is locked from then on.
  count_sent_at timestamptz,
  count_confirmed_at timestamptz,
  final_kg numeric(6,2),
  final_price int,
  paid_at timestamptz,
  wash_started_at timestamptz,
  wash_ends_at timestamptz,
  placed_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.orders (student_id, created_at desc);
create index on public.orders (laundry_id, status);
-- One open request at a time per student.
create unique index one_request_per_student on public.orders (student_id) where status = 'requested';

create table public.order_items (
  order_id uuid not null references public.orders on delete cascade,
  item_id int not null references public.clothing_items,
  -- 0 when the rider's count found none of this item, or the student never listed it.
  quantity int not null check (quantity between 0 and 99),
  ordered_quantity int not null check (ordered_quantity between 0 and 99),
  estimated_kg numeric(5,3) not null,
  primary key (order_id, item_id)
);

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders on delete cascade,
  rider_id uuid references public.riders on delete set null,
  kind public.trip_kind not null,
  status public.trip_status not null default 'offering',
  accepted_at timestamptz,
  arrived_at timestamptz,
  collected_at timestamptz,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.trips (rider_id, status);
create unique index one_live_trip_per_order on public.trips (order_id)
  where status in ('offering', 'accepted', 'collected');

create table public.trip_offers (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips on delete cascade,
  rider_id uuid not null references public.riders on delete cascade,
  answer public.offer_answer not null default 'pending',
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (trip_id, rider_id)
);
create index on public.trip_offers (rider_id, answer);
create index on public.trip_offers (expires_at) where answer = 'pending';

-- Every weighing is kept, so a re-weigh never hides the first reading.
create table public.weighings (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders on delete cascade,
  attempt int not null,
  kg numeric(6,2) not null check (kg between 0.1 and 100),
  scale_photo text not null unique,
  recorded_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  unique (order_id, attempt)
);

-- No payment provider is chosen yet. One can be connected later through mark_paid.
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders on delete cascade,
  amount int not null check (amount > 0),
  currency text not null default 'GHS',
  status public.payment_status not null default 'pending',
  channel public.payment_channel not null,
  reference text not null unique,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.payments (order_id);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  order_id uuid references public.orders on delete cascade,
  title text not null,
  message text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.notifications (user_id, created_at desc);

create table public.rider_locations (
  rider_id uuid primary key references public.riders on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  updated_at timestamptz not null default now()
);

-- ── Who can see what ────────────────────────────────────────────────────────

create schema if not exists private;
grant usage on schema private to authenticated;

create function private.my_laundry() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.laundries where owner_id = (select auth.uid())
$$;

-- The student may follow a rider only while that rider is coming to them.
create function private.can_follow_rider(p_rider uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.trips t join public.orders o on o.id = t.order_id
    where t.rider_id = p_rider and o.student_id = (select auth.uid())
      and ((t.kind = 'pickup' and t.status = 'accepted') or (t.kind = 'return' and t.status = 'collected')))
$$;

-- Scale photos live at <order id>/<file>. The student, the laundry and the rider on the order can open them.
create function private.can_see_order_folder(p_folder text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.orders o
    where o.id::text = p_folder
      and (o.student_id = (select auth.uid())
        or (o.laundry_id = private.my_laundry() and o.placed_at is not null)))
$$;
create function private.can_add_scale_photo(p_folder text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.orders o
    where o.id::text = p_folder and o.laundry_id = private.my_laundry()
      and o.status in ('at_laundry', 'reweigh'))
$$;
revoke all on all functions in schema private from public;
grant execute on all functions in schema private to authenticated;

alter table public.app_settings enable row level security;
alter table public.hostels enable row level security;
alter table public.profiles enable row level security;
alter table public.student_verifications enable row level security;
alter table public.laundries enable row level security;
alter table public.riders enable row level security;
alter table public.clothing_categories enable row level security;
alter table public.clothing_items enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.trips enable row level security;
alter table public.trip_offers enable row level security;
alter table public.weighings enable row level security;
alter table public.payments enable row level security;
alter table public.notifications enable row level security;
alter table public.rider_locations enable row level security;

revoke all on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;

grant select on public.hostels, public.clothing_categories, public.clothing_items to anon, authenticated;
grant select on public.app_settings, public.profiles, public.student_verifications, public.laundries,
  public.riders, public.orders, public.trips, public.trip_offers, public.notifications,
  public.rider_locations to authenticated;
grant update (full_name, hostel_id, room, push_token) on public.profiles to authenticated;
grant update (read_at) on public.notifications to authenticated;

create policy "anyone reads hostels" on public.hostels for select using (is_active);
create policy "anyone reads clothing types" on public.clothing_categories for select using (true);
create policy "anyone reads clothing items" on public.clothing_items for select using (is_active);
create policy "signed in reads settings" on public.app_settings for select to authenticated using (true);
create policy "signed in reads laundries" on public.laundries for select to authenticated using (true);
create policy "own profile" on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy "edit own profile" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy "own verification" on public.student_verifications for select to authenticated
  using (student_id = (select auth.uid()));
create policy "rider or their laundry" on public.riders for select to authenticated
  using (id = (select auth.uid()) or laundry_id = (select private.my_laundry()));
-- Riders have no direct access to orders, so prices never reach them.
create policy "student or laundry reads order" on public.orders for select to authenticated
  using (student_id = (select auth.uid())
    or (laundry_id = (select private.my_laundry()) and placed_at is not null));
create policy "rider reads own trips" on public.trips for select to authenticated using (rider_id = (select auth.uid()));
create policy "rider reads own offers" on public.trip_offers for select to authenticated using (rider_id = (select auth.uid()));
create policy "own notifications" on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy "mark own notifications" on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "rider or waiting student" on public.rider_locations for select to authenticated
  using (rider_id = (select auth.uid()) or private.can_follow_rider(rider_id));

-- ── Photos ──────────────────────────────────────────────────────────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('student-ids', 'student-ids', false, 5242880, array['image/jpeg', 'image/png']),
  ('scale-photos', 'scale-photos', false, 5242880, array['image/jpeg', 'image/png'])
on conflict (id) do nothing;

create policy "student adds own id" on storage.objects for insert to authenticated
  with check (bucket_id = 'student-ids' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "student sees own id" on storage.objects for select to authenticated
  using (bucket_id = 'student-ids' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "student removes own id" on storage.objects for delete to authenticated
  using (bucket_id = 'student-ids' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "laundry adds scale photo" on storage.objects for insert to authenticated
  with check (bucket_id = 'scale-photos' and private.can_add_scale_photo((storage.foldername(name))[1]));
create policy "order sides see scale photo" on storage.objects for select to authenticated
  using (bucket_id = 'scale-photos' and private.can_see_order_folder((storage.foldername(name))[1]));

-- ── Live updates ────────────────────────────────────────────────────────────

alter publication supabase_realtime add table public.orders, public.trips, public.trip_offers, public.rider_locations;
