-- The app is now called Laundry Express. This changes the old name in every message the database sends.
do $$
declare f oid;
begin
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prokind = 'f' and p.prosrc like '%Laundry Dash%'
  loop
    execute replace(pg_get_functiondef(f), 'Laundry Dash', 'Laundry Express');
  end loop;
end $$;
