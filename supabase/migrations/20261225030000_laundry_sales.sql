-- The laundry's Sales tab. A sale counts on the day the student pays, in Ghana time. Amounts are in pesewas.
create index on public.orders (laundry_id, paid_at) where paid_at is not null;

-- The last 7 days with their totals, this month's total, and the paid orders of one day (today, unless p_day is one of the 7).
create function public.laundry_sales(p_day date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v uuid := private.need_laundry();
  v_today date := (now() at time zone 'Africa/Accra')::date;
  v_day date := case when p_day between v_today - 6 and v_today then p_day else v_today end;
begin
  return jsonb_build_object(
    'today', v_today,
    'day', v_day,
    'days', (select jsonb_agg(jsonb_build_object('day', d.day, 'orders', s.orders, 'students_paid', s.students_paid,
        'commission', s.commission, 'laundry_gets', s.laundry_gets) order by d.day)
      from (select v_today - n as day from generate_series(0, 6) n) d
      cross join lateral (select count(*) as orders, coalesce(sum(o.final_price), 0) as students_paid,
          coalesce(sum(o.commission_amount), 0) as commission, coalesce(sum(o.laundry_amount), 0) as laundry_gets
        from public.orders o where o.laundry_id = v
          and o.paid_at >= d.day::timestamp at time zone 'Africa/Accra' and o.paid_at < (d.day + 1)::timestamp at time zone 'Africa/Accra') s),
    'month', (select jsonb_build_object('orders', count(*), 'laundry_gets', coalesce(sum(o.laundry_amount), 0))
      from public.orders o where o.laundry_id = v and o.paid_at >= date_trunc('month', v_today::timestamp) at time zone 'Africa/Accra'),
    'orders', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'order_number', o.order_number, 'student_name', p.full_name,
        'paid_at', o.paid_at, 'final_kg', o.final_kg, 'laundry_amount', o.laundry_amount) order by o.paid_at desc), '[]')
      from public.orders o left join public.profiles p on p.id = o.student_id where o.laundry_id = v
        and o.paid_at >= v_day::timestamp at time zone 'Africa/Accra' and o.paid_at < (v_day + 1)::timestamp at time zone 'Africa/Accra'));
end $$;

revoke execute on function public.laundry_sales from public, anon;
grant execute on function public.laundry_sales to authenticated;
