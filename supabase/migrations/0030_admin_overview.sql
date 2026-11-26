-- Admin Overview: every number and list on the page in one read (owner only). Nothing here is stored: it is counted
-- from the real tables each time the page opens.

create or replace function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_today date := public.today_ist();
  v jsonb;
begin
  perform public.assert_owner();
  select jsonb_build_object(
    'today', v_today,
    -- Stat cards
    'resorts_live',   (select count(*) from public.hotels where status = 'live'),
    'resorts_other',  (select count(*) from public.hotels where status <> 'live'),
    'room_types',     (select count(*) from public.room_types r join public.hotels h on h.id = r.hotel_id where r.is_active and h.status = 'live'),
    'rooms_total',    (select coalesce(sum(r.room_count), 0) from public.room_types r join public.hotels h on h.id = r.hotel_id where r.is_active and h.status = 'live'),
    'arrivals',       (select count(*) from public.bookings where check_in = v_today and status in ('confirmed', 'checked_in', 'cancel_requested')),
    'departures',     (select count(*) from public.bookings where check_out = v_today and status in ('confirmed', 'checked_in', 'cancel_requested', 'completed')),
    'to_confirm',     (select count(*) from public.bookings where status = 'pending_payment'),
    'to_confirm_old', (select count(*) from public.bookings where status = 'pending_payment' and created_at < now() - interval '2 hours'),
    -- Needs attention
    'cancel_requests', (select count(*) from public.bookings where status = 'cancel_requested'),
    'payments_check',  (select count(*) from public.bookings where needs_attention is not null),
    'no_price', (select coalesce(jsonb_agg(jsonb_build_object('hotel_id', h.id, 'hotel', h.name, 'room', r.name) order by h.name, r.name), '[]'::jsonb)
                   from public.room_types r join public.hotels h on h.id = r.hotel_id
                  where r.is_active and h.status = 'live' and (r.weekday_price_paise = 0 or r.weekend_price_paise = 0)),
    'no_photos', (select coalesce(jsonb_agg(jsonb_build_object('hotel_id', h.id, 'hotel', h.name) order by h.name), '[]'::jsonb)
                    from public.hotels h where h.status = 'live' and jsonb_array_length(h.photos) = 0),
    -- Recent activity: the latest syncs and booking changes
    'activity', (select coalesce(jsonb_agg(u.x order by u.at desc), '[]'::jsonb) from (
        select * from (
          (select s.at, jsonb_build_object('at', s.at, 'kind', case when s.ok then 'sync' else 'sync_failed' end,
                    'text', case when s.ok then format('Sync: %s resorts, %s rooms', s.hotels, s.rooms)
                                 else 'Sync failed: ' || left(coalesce(s.message, 'unknown error'), 120) end) as x
             from public.sync_runs s order by s.at desc limit 6)
          union all
          (select l.at, jsonb_build_object('at', l.at, 'kind', 'booking',
                    'text', case
                      when l.action = 'bookings.insert' then format('New booking %s%s', l.after ->> 'code', coalesce(' · ' || h.name, ''))
                      when l.before ->> 'status' is distinct from l.after ->> 'status'
                        then format('Booking %s: %s → %s', coalesce(l.after ->> 'code', l.before ->> 'code'),
                                    replace(l.before ->> 'status', '_', ' '), replace(l.after ->> 'status', '_', ' '))
                      else format('Booking %s updated', coalesce(l.after ->> 'code', l.before ->> 'code')) end) as x
             from public.audit_log l left join public.hotels h on h.id = l.hotel_id
            where l.entity = 'bookings' order by l.at desc limit 6)
        ) both_ order by at desc limit 8) u)
  ) into v;
  return v;
end $$;
revoke all on function public.admin_overview() from public, anon;
grant execute on function public.admin_overview() to authenticated, service_role;
