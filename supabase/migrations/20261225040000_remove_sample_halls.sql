-- Removes Unity Hall and Palm Hall, the two made-up halls from the practice data. On a project without them this does nothing.
-- The practice accounts move to real halls, and the two practice laundries from Kumasi to Legon, so rides stay short.
update public.profiles p set hostel_id = real.id
  from public.hostels old, public.hostels real
  where p.hostel_id = old.id and p.phone like '2332000001__'
    and ((old.id = '00000000-0000-0000-0000-0000000000a1' and old.name = 'Unity Hall' and real.name = 'Legon Hall')
      or (old.id = '00000000-0000-0000-0000-0000000000a2' and old.name = 'Palm Hall' and real.name = 'Volta Hall'));

update public.laundries l set lat = v.lat, lng = v.lng
  from (values ('Fresh Fold', '233200000150', 6.6752, 5.6432, -0.1768), ('Campus Wash', '233200000151', 6.6731, 5.6528, -0.1836)) as v (name, phone, old_lat, lat, lng),
    public.profiles p
  where p.id = l.owner_id and p.phone = v.phone and l.name = v.name and l.lat = v.old_lat;

-- A hall that an order or another account still points to stays hidden instead.
delete from public.hostels h
  where h.id in ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2') and h.name in ('Unity Hall', 'Palm Hall')
    and not exists (select 1 from public.profiles p where p.hostel_id = h.id)
    and not exists (select 1 from public.orders o where o.hostel_id = h.id);
