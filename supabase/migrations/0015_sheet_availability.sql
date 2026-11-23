-- 0015_sheet_availability.sql: rooms the hotels mark as taken in their own availability sheet
-- (walk-ins, agent bookings, maintenance…) are not sold online.
-- Each hotel's sheet has one tab per month; the website counts the filled boxes per room type per night.
-- Only the counts are stored here. What is written in the boxes (guest names) never leaves the sheet.

-- Link to the hotel's availability sheet (the Google Sheet id). Empty = the hotel keeps no sheet.
alter table public.hotels add column if not exists availability_sheet text;

create table public.sheet_taken (
  room_type_id uuid not null references public.room_types(id) on delete cascade,
  night        date not null,
  rooms        integer not null check (rooms > 0),
  primary key (room_type_id, night)
);
alter table public.sheet_taken enable row level security;
revoke all on public.sheet_taken from public, anon, authenticated;
grant all on public.sheet_taken to service_role;
grant select on public.sheet_taken to authenticated;
create policy sheet_taken_read on public.sheet_taken for select to authenticated using (public.is_owner_or_staff());

-- Same as 0002, plus: "blocked" also counts the rooms taken in the hotel's sheet.
create or replace function public.room_availability(p_room_type_id uuid, p_from date, p_to date)
returns table (night date, room_count integer, booked integer, held integer, blocked integer, closed boolean, free integer)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_hotel uuid;
begin
  select hotel_id into v_hotel from public.room_types where id = p_room_type_id;
  if v_hotel is null then raise exception 'room_type_not_found' using errcode = 'P0001'; end if;
  perform public.assert_can_operate_hotel(v_hotel);
  perform public.assert_dates(p_from, p_to);
  return query
  with rt as (select * from public.room_types where id = p_room_type_id),
  nights as (select n::date as night from generate_series(p_from::timestamp, (p_to - 1)::timestamp, interval '1 day') n),
  c as (
    select ns.night, rt.room_count,
      coalesce((select sum(bi.rooms) from public.booking_items bi join public.bookings b on b.id = bi.booking_id
                 where bi.room_type_id = rt.id
                   and b.status in ('confirmed', 'checked_in', 'completed', 'cancel_requested')
                   and b.check_in <= ns.night and b.check_out > ns.night), 0)::integer as booked,
      coalesce((select sum(h.rooms) from public.holds h
                 where h.room_type_id = rt.id and h.status = 'active' and h.expires_at > now()
                   and h.from_date <= ns.night and h.to_date > ns.night), 0)::integer as held,
      (coalesce((select sum(bl.rooms) from public.blocks bl
                  where bl.room_type_id = rt.id and bl.kind = 'walk_in' and bl.released_at is null
                    and bl.from_date <= ns.night and bl.to_date > ns.night), 0)
       + coalesce((select st.rooms from public.sheet_taken st
                    where st.room_type_id = rt.id and st.night = ns.night), 0))::integer as blocked,
      (not rt.is_active or exists (
         select 1 from public.blocks bl
          where bl.hotel_id = rt.hotel_id and bl.kind = 'closure' and bl.released_at is null
            and (bl.room_type_id is null or bl.room_type_id = rt.id)
            and bl.from_date <= ns.night and bl.to_date > ns.night)) as closed
    from rt cross join nights ns
  )
  select c.night, c.room_count, c.booked, c.held, c.blocked, c.closed,
         case when c.closed then 0 else greatest(0, c.room_count - c.booked - c.held - c.blocked) end
    from c order by c.night;
end $$;

-- One Sync = catalog + sheet counts in ONE transaction: either everything lands or nothing changes.
-- p_taken:      [{hotel_slug, room, night, rooms}] from the hotels' month tabs.
-- p_replace:    hotels whose counts are replaced by p_taken (sheet read, or no sheet = cleared).
--               Hotels left out keep their last counts (their sheet could not be read this time).
-- p_sheets:     [{hotel_slug, availability_sheet}] the link saved on each hotel.
-- Returns sync_catalog's result plus "overbooked": nights where sheet + online bookings exceed the rooms.
create or replace function public.sync_all(p_hotels jsonb, p_rooms jsonb, p_taken jsonb, p_replace text[], p_sheets jsonb,
                                           p_source text default null, p_message text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  run  jsonb;
  over jsonb;
  bad  text;
  msg  text;
begin
  run := public.sync_catalog(p_hotels, p_rooms, p_source, p_message);

  update public.hotels h set availability_sheet = nullif(x ->> 'availability_sheet', '')
    from jsonb_array_elements(coalesce(p_sheets, '[]')) x
   where h.slug = x ->> 'hotel_slug';

  -- A count for a room the catalog doesn't know is a bug in the reader, not something to guess.
  select x ->> 'hotel_slug' || ' / ' || (x ->> 'room') into bad
    from jsonb_array_elements(coalesce(p_taken, '[]')) x
   where not exists (select 1 from public.room_types r join public.hotels h on h.id = r.hotel_id
                      where h.slug = x ->> 'hotel_slug' and r.name = x ->> 'room')
   limit 1;
  if bad is not null then raise exception 'sheet_unknown_room' using errcode = 'P0001', detail = bad; end if;

  delete from public.sheet_taken st using public.room_types r, public.hotels h
   where st.room_type_id = r.id and r.hotel_id = h.id and h.slug = any(coalesce(p_replace, '{}'));
  -- Past nights are not stored: nobody can book them.
  insert into public.sheet_taken (room_type_id, night, rooms)
  select r.id, (x ->> 'night')::date, (x ->> 'rooms')::integer
    from jsonb_array_elements(coalesce(p_taken, '[]')) x
    join public.hotels h on h.slug = x ->> 'hotel_slug'
    join public.room_types r on r.hotel_id = h.id and r.name = x ->> 'room'
   where h.slug = any(coalesce(p_replace, '{}'))
     and (x ->> 'rooms')::integer > 0
     and (x ->> 'night')::date >= public.today_ist();

  -- Nights where the sheet and the online bookings together use more rooms than the hotel has.
  select coalesce(jsonb_agg(jsonb_build_object('resort', o.resort, 'room', o.room, 'night', o.night,
                                               'rooms', o.room_count, 'sheet', o.sheet, 'online', o.online)
                            order by o.night, o.resort, o.room), '[]')
    into over
    from (
      select h.name as resort, r.name as room, st.night, r.room_count, st.rooms as sheet,
             coalesce((select sum(bi.rooms) from public.booking_items bi join public.bookings b on b.id = bi.booking_id
                        where bi.room_type_id = r.id
                          and b.status in ('confirmed', 'checked_in', 'completed', 'cancel_requested')
                          and b.check_in <= st.night and b.check_out > st.night), 0)::integer as online
        from public.sheet_taken st
        join public.room_types r on r.id = st.room_type_id
        join public.hotels h on h.id = r.hotel_id
       where h.slug = any(coalesce(p_replace, '{}'))
    ) o
   where o.sheet + o.online > o.room_count;

  -- The admin shows the run's message, so overbooked nights go there too.
  if jsonb_array_length(over) > 0 then
    select 'Overbooked: ' || string_agg(format('%s, %s, %s: %s rooms but %s taken in the sheet + %s online',
                                               o ->> 'resort', o ->> 'room', to_char((o ->> 'night')::date, 'DD Mon YYYY'),
                                               o ->> 'rooms', o ->> 'sheet', o ->> 'online'), ' · ')
      into msg
      from (select o from jsonb_array_elements(over) o limit 10) t;
    if jsonb_array_length(over) > 10 then msg := msg || format(' · and %s more', jsonb_array_length(over) - 10); end if;
    msg := concat_ws(' · ', msg, p_message);
    update public.sync_runs set message = left(msg, 2000)
     where id = (select id from public.sync_runs order by at desc, id desc limit 1);
    run := run || jsonb_build_object('message', msg);
  end if;

  return run || jsonb_build_object('overbooked', over,
    'taken', (select count(*) from public.sheet_taken st join public.room_types r on r.id = st.room_type_id
                join public.hotels h on h.id = r.hotel_id where h.slug = any(coalesce(p_replace, '{}'))));
end $$;

revoke execute on function public.sync_all(jsonb, jsonb, jsonb, text[], jsonb, text, text) from public, anon, authenticated;
grant execute on function public.sync_all(jsonb, jsonb, jsonb, text[], jsonb, text, text) to service_role;
