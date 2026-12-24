-- Practice data for a local or test project. Never run this on the live project.
-- Every account's password is "laundry123". Hostels, laundries and positions are samples.
update public.app_settings set test_payments = true;

insert into public.hostels (id, name, lat, lng) values
  ('00000000-0000-0000-0000-0000000000a1', 'Unity Hall', 6.6800, -1.5745),
  ('00000000-0000-0000-0000-0000000000a2', 'Palm Hall', 6.6778, -1.5716);

create function pg_temp.add_user(p_phone text, p_name text) returns void language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into auth.users (instance_id, id, aud, role, phone, encrypted_password, phone_confirmed_at, created_at, updated_at,
    raw_app_meta_data, raw_user_meta_data, confirmation_token, recovery_token, email_change, email_change_token_new)
  values ('00000000-0000-0000-0000-000000000000', v, 'authenticated', 'authenticated', p_phone,
    extensions.crypt('laundry123', extensions.gen_salt('bf')), now(), now(), now(), '{"provider":"phone","providers":["phone"]}',
    jsonb_build_object('full_name', p_name, 'student_number', '20418837',
      'hostel_id', '00000000-0000-0000-0000-0000000000a1', 'room', '214'), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v, v::text, 'phone', jsonb_build_object('sub', v::text, 'phone', p_phone), now(), now(), now());
end $$;

select pg_temp.add_user('233200000142', 'Maya Cole');
select pg_temp.add_user('233200000143', 'Sam Boyd');
select pg_temp.add_user('233200000150', 'Fresh Fold');
select pg_temp.add_user('233200000151', 'Campus Wash');
select pg_temp.add_user('233200000160', 'Daniel Kay');
select pg_temp.add_user('233200000161', 'Esi Owu');
select pg_temp.add_user('233200000162', 'Kojo Lamp');
select pg_temp.add_user('233200000163', 'Yaw Tetteh');

update public.profiles set hostel_id = '00000000-0000-0000-0000-0000000000a2', room = '108' where phone = '233200000143';
select public.approve_student('0200000142'), public.approve_student('0200000143');
select public.make_laundry('0200000150', 'Fresh Fold', 6.6752, -1.5762, 1500);
select public.make_laundry('0200000151', 'Campus Wash', 6.6731, -1.5709, 1800);
update public.laundries set is_open = true, phone = '020 000 0150', transport_fee = 1000, address = '12 Hall Road', gps_address = 'AK-000-0001',
  opens_at = '07:00', closes_at = '20:00' where name = 'Fresh Fold';
update public.laundries set is_open = true, phone = '020 000 0151', transport_fee = 800, address = '3 Market Street', gps_address = 'AK-000-0002',
  opens_at = '08:00', closes_at = '18:00' where name = 'Campus Wash';
insert into public.laundry_packages (laundry_id, name, price_per_kg, wash_minutes)
  select id, 'Wash and iron', 2200, 480 from public.laundries where name = 'Fresh Fold';
insert into public.laundry_packages (laundry_id, name, price_per_kg, wash_minutes)
  select id, 'Express wash', 2500, 120 from public.laundries where name = 'Fresh Fold';
select public.make_rider('0200000160', 'Fresh Fold'), public.make_rider('0200000161', 'Fresh Fold'),
  public.make_rider('0200000162', 'Fresh Fold'), public.make_rider('0200000163', 'Campus Wash');
delete from public.notifications;
