-- The University of Ghana halls and hostels students choose from. Each annex, ISH block and Valco phase is its own
-- choice, because riders go to that building. Positions: OpenStreetMap, and Google Maps for the two at Okponglo.
insert into public.hostels (name, lat, lng)
select v.name, v.lat, v.lng from (values
  ('Legon Hall', 5.64937, -0.18800),
  ('Legon Hall Annex C', 5.64740, -0.18891),
  ('Akuafo Hall', 5.64936, -0.18609),
  ('Akuafo Hall Annex C', 5.64743, -0.18522),
  ('Akuafo Hall Annex D', 5.64738, -0.18592),
  ('Commonwealth Hall', 5.65080, -0.19267),
  ('Volta Hall', 5.65177, -0.18954),
  ('Mensah Sarbah Hall', 5.64569, -0.18660),
  ('Mensah Sarbah Hall Annex C', 5.64538, -0.18526),
  ('Mensah Sarbah Hall Annex D', 5.64539, -0.18570),
  ('Hilla Limann Hall', 5.63749, -0.18465),
  ('Alexander Adum Kwapong Hall', 5.63688, -0.18573),
  ('Elizabeth Frances Sey Hall', 5.63594, -0.18737),
  ('Jean Nelson Aka Hall', 5.63534, -0.18848),
  ('Jubilee Hall', 5.64046, -0.18626),
  ('African Hall (Pent)', 5.65830, -0.18170),
  ('Evandy Hall', 5.66311, -0.18181),
  ('Bani Hall', 5.66326, -0.18000),
  ('James Topp Nelson Yankah Hall (TF)', 5.66626, -0.18209),
  ('International Students Hostel 1 (ISH)', 5.63977, -0.18514),
  ('International Students Hostel 2 (ISH)', 5.64155, -0.18609),
  ('Valco Hall Phase 1', 5.64476, -0.18688),
  ('Valco Hall Phase 2', 5.64421, -0.18685),
  ('Vikings Hostel', 5.64441, -0.18563),
  ('Bethel Lodge Hostel', 5.64238, -0.17715),
  ('Supreme Hostel', 5.64097, -0.17649)
) as v (name, lat, lng)
where not exists (select 1 from public.hostels h where lower(h.name) = lower(v.name));

-- The two made-up halls from the practice data are no longer offered.
update public.hostels set is_active = false
  where id in ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2') and name in ('Unity Hall', 'Palm Hall');

-- A hidden hall can't be chosen at sign-up, but the students who live there, and their riders, still see its name and place.
drop policy "anyone reads hostels" on public.hostels;
create policy "signed out reads halls to choose" on public.hostels for select to anon using (is_active);
create policy "signed in reads halls" on public.hostels for select to authenticated using (true);
