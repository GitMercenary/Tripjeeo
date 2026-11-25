-- 0026_sheet_read_fixes.sql: fixes from the sheet test (Test 6), reading side.
-- 1. A broken row in the sheet no longer switches anything off: the reader lists those hotels / rooms in p_keep and
--    the sync leaves them exactly as they were (also their counts from the hotel's month sheet).
-- 2. A room is the same room whatever the spelling (case, spaces, dashes): "River view cottage" renames
--    "River-view cottage" instead of creating a second, empty room type that could be sold again.
-- 3. sync_removal_conflicts(): a room (or live hotel) that has bookings can't disappear from the sheet. To stop
--    selling it, the owner sets active to no / the hotel to hidden. The sync stops before changing anything.
-- 4. The sync message names the hotels and rooms that were switched off or hidden.

create or replace function public.norm_name(p_name text) returns text
language sql immutable as $$
  select btrim(regexp_replace(lower(coalesce(p_name, '')), '[^[:alnum:]]+', ' ', 'g'))
$$;

drop function if exists public.sync_catalog(jsonb, jsonb, text, text);
create or replace function public.sync_catalog(p_hotels jsonb, p_rooms jsonb, p_source text default null, p_message text default null,
                                               p_keep jsonb default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  n_hotels integer;
  n_rooms  integer;
  n_hidden integer := 0;
  n        integer;
  run_at   timestamptz;
  v_hid    text[];
  v_off    text[];
  msg      text := p_message;
begin
  perform public.assert_owner();
  if jsonb_typeof(p_hotels) <> 'array' or jsonb_array_length(p_hotels) = 0 then
    raise exception 'sheet_empty' using errcode = 'P0001';
  end if;
  perform set_config('app.actor', 'system:sheet-sync', true);
  perform public.set_action('catalog.sync');

  insert into public.hotels as h (slug, name, status, area, address, description, lat, lng, maps_url, check_in_time, check_out_time,
                                  amenities, cancellation_policy, house_rules, photos, contact_phone, commission_pct)
  select x.slug, x.name, coalesce(x.status, 'live')::public.hotel_status, x.area, x.address, x.description, x.lat, x.lng, x.maps_url,
         coalesce(x.check_in_time, '13:00'), coalesce(x.check_out_time, '11:00'),
         coalesce(x.amenities, '{}'), x.cancellation_policy, x.house_rules, coalesce(x.photos, '[]'), x.contact_phone,
         coalesce(x.commission_pct, 0)
    from jsonb_to_recordset(p_hotels) as x(slug text, name text, status text, area text, address text, description text,
           lat numeric, lng numeric, maps_url text, check_in_time time, check_out_time time, amenities text[],
           cancellation_policy text, house_rules text, photos jsonb, contact_phone text, commission_pct numeric)
  on conflict (slug) do update set
    name = excluded.name, status = excluded.status, area = excluded.area,
    address = coalesce(excluded.address, h.address), description = excluded.description,
    lat = coalesce(excluded.lat, h.lat), lng = coalesce(excluded.lng, h.lng), maps_url = coalesce(excluded.maps_url, h.maps_url),
    check_in_time = excluded.check_in_time, check_out_time = excluded.check_out_time,
    amenities = excluded.amenities, cancellation_policy = excluded.cancellation_policy, house_rules = excluded.house_rules,
    -- An empty photo cell keeps the photos already there.
    photos = case when jsonb_array_length(excluded.photos) > 0 then excluded.photos else h.photos end,
    contact_phone = coalesce(excluded.contact_phone, h.contact_phone),
    commission_pct = excluded.commission_pct;
  get diagnostics n_hotels = row_count;

  -- Live resorts that are no longer in the sheet stop showing to guests (a resort whose row is only broken is kept).
  with hid as (
    update public.hotels set status = 'hidden'
     where status = 'live'
       and slug not in (select x ->> 'slug' from jsonb_array_elements(p_hotels) x)
       and slug not in (select k from jsonb_array_elements_text(coalesce(p_keep -> 'hotels', '[]'::jsonb)) k)
    returning name)
  select count(*), array_agg(name order by name) into n, v_hid from hid;
  n_hidden := n_hidden + n;

  -- Same room, different spelling (case, spaces, dashes): rename it, never make a second one.
  update public.room_types r set name = x.name
    from jsonb_to_recordset(coalesce(p_rooms, '[]'::jsonb)) as x(hotel_slug text, name text), public.hotels h
   where h.slug = x.hotel_slug and r.hotel_id = h.id and r.name <> x.name
     and public.norm_name(r.name) = public.norm_name(x.name)
     and not exists (select 1 from public.room_types r2 where r2.hotel_id = h.id and r2.name = x.name)
     and (select count(*) from public.room_types r3 where r3.hotel_id = h.id and public.norm_name(r3.name) = public.norm_name(x.name)) = 1;

  insert into public.room_types as r (hotel_id, name, description, room_count, max_guests, weekday_price_paise, weekend_price_paise,
                                      extra_adult_paise, meals, photos, is_active, sort_order)
  select h.id, x.name, x.description, x.room_count, coalesce(x.max_guests, 2), x.weekday_price_paise,
         coalesce(x.weekend_price_paise, x.weekday_price_paise), coalesce(x.extra_adult_paise, 0), x.meals,
         coalesce(x.photos, '[]'), coalesce(x.is_active, true), coalesce(x.sort_order, 0)
    from jsonb_to_recordset(coalesce(p_rooms, '[]')) as x(hotel_slug text, name text, description text, room_count integer,
           max_guests integer, weekday_price_paise integer, weekend_price_paise integer, extra_adult_paise integer,
           meals text, photos jsonb, is_active boolean, sort_order integer)
    join public.hotels h on h.slug = x.hotel_slug
  on conflict (hotel_id, name) do update set
    description = excluded.description, room_count = excluded.room_count, max_guests = excluded.max_guests,
    weekday_price_paise = excluded.weekday_price_paise, weekend_price_paise = excluded.weekend_price_paise,
    extra_adult_paise = excluded.extra_adult_paise, meals = excluded.meals,
    photos = case when jsonb_array_length(excluded.photos) > 0 then excluded.photos else r.photos end,
    is_active = excluded.is_active, sort_order = excluded.sort_order;
  get diagnostics n_rooms = row_count;

  -- Rooms of a synced resort that left the sheet are no longer sold (a room whose row is only broken is kept).
  with off as (
    update public.room_types r set is_active = false
      from public.hotels h
     where h.id = r.hotel_id and r.is_active
       and h.slug in (select x ->> 'slug' from jsonb_array_elements(p_hotels) x)
       and not exists (select 1 from jsonb_array_elements(coalesce(p_rooms, '[]'::jsonb)) y
                        where y ->> 'hotel_slug' = h.slug and public.norm_name(y ->> 'name') = public.norm_name(r.name))
       and not exists (select 1 from jsonb_array_elements(coalesce(p_keep -> 'rooms', '[]'::jsonb)) k
                        where k ->> 'hotel_slug' = h.slug and public.norm_name(k ->> 'name') = public.norm_name(r.name))
    returning h.name as hotel, r.name as room)
  select count(*), array_agg(hotel || ' / ' || room order by hotel, room) into n, v_off from off;
  n_hidden := n_hidden + n;

  if v_hid is not null then msg := concat_ws(' · ', msg, 'Hidden, no longer in the Resorts tab: ' || array_to_string(v_hid, ', ')); end if;
  if v_off is not null then msg := concat_ws(' · ', msg, 'Switched off, no longer in the Rooms tab: ' || array_to_string(v_off, ', ')); end if;
  msg := left(msg, 2000);

  insert into public.sync_runs (ok, source, hotels, rooms, hidden, message)
  values (true, p_source, n_hotels, n_rooms, n_hidden, msg)
  returning at into run_at;

  return jsonb_build_object('ok', true, 'at', run_at, 'hotels', n_hotels, 'rooms', n_rooms, 'hidden', n_hidden, 'message', msg);
end $$;
revoke execute on function public.sync_catalog(jsonb, jsonb, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.sync_catalog(jsonb, jsonb, text, text, jsonb) to service_role;

-- A room (or live hotel) with bookings can't vanish from the sheet: a rename looks exactly like a removal plus a new
-- room, and the new room would start with no bookings. Returns [{kind, resort, room, bookings, night}], empty when fine.
create or replace function public.sync_removal_conflicts(p_hotels jsonb, p_rooms jsonb, p_keep jsonb default null) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  with listed as (select x ->> 'slug' as slug from jsonb_array_elements(coalesce(p_hotels, '[]'::jsonb)) x),
  gone_rooms as (
    select h.name as resort, r.name as room, r.id as room_id
      from public.room_types r join public.hotels h on h.id = r.hotel_id
     where r.is_active and h.slug in (select slug from listed)
       and not exists (select 1 from jsonb_array_elements(coalesce(p_rooms, '[]'::jsonb)) y
                        where y ->> 'hotel_slug' = h.slug and public.norm_name(y ->> 'name') = public.norm_name(r.name))
       and not exists (select 1 from jsonb_array_elements(coalesce(p_keep -> 'rooms', '[]'::jsonb)) k
                        where k ->> 'hotel_slug' = h.slug and public.norm_name(k ->> 'name') = public.norm_name(r.name))
  ),
  gone_hotels as (
    select h.id, h.name as resort
      from public.hotels h
     where h.status = 'live' and h.slug not in (select slug from listed)
       and h.slug not in (select k from jsonb_array_elements_text(coalesce(p_keep -> 'hotels', '[]'::jsonb)) k)
  ),
  room_use as (
    select g.resort, g.room, count(distinct b.id)::integer as bookings, min(greatest(b.check_in, public.today_ist())) as night
      from gone_rooms g
      join public.booking_items bi on bi.room_type_id = g.room_id
      join public.bookings b on b.id = bi.booking_id
     where b.status in ('confirmed', 'checked_in', 'cancel_requested') and b.check_out > public.today_ist()
     group by g.resort, g.room
    union all
    select g.resort, g.room, count(distinct ho.id)::integer, min(greatest(ho.from_date, public.today_ist()))
      from gone_rooms g
      join public.holds ho on ho.room_type_id = g.room_id and ho.status = 'active' and ho.expires_at > now()
     group by g.resort, g.room
  ),
  hotel_use as (
    select g.resort, count(distinct b.id)::integer as bookings, min(greatest(b.check_in, public.today_ist())) as night
      from gone_hotels g
      join public.bookings b on b.hotel_id = g.id
     where b.status in ('confirmed', 'checked_in', 'cancel_requested') and b.check_out > public.today_ist()
     group by g.resort
  )
  select coalesce(jsonb_agg(x order by x ->> 'resort', x ->> 'room'), '[]'::jsonb) from (
    select jsonb_build_object('kind', 'room', 'resort', resort, 'room', room, 'bookings', sum(bookings), 'night', min(night)) as x
      from room_use group by resort, room
    union all
    select jsonb_build_object('kind', 'hotel', 'resort', resort, 'room', null, 'bookings', bookings, 'night', night) from hotel_use
  ) t
$$;
revoke all on function public.sync_removal_conflicts(jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.sync_removal_conflicts(jsonb, jsonb, jsonb) to service_role;

-- Same as 0008, but a room is matched by its spelling-free name (so a renamed room is still checked).
create or replace function public.sync_room_conflicts(p_rooms jsonb) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  with x as (
    select r.id, h.name as resort, r.name as room, (y ->> 'room_count')::integer as new_count
      from jsonb_array_elements(coalesce(p_rooms, '[]')) y
      join public.hotels h on h.slug = y ->> 'hotel_slug'
      join public.room_types r on r.hotel_id = h.id and public.norm_name(r.name) = public.norm_name(y ->> 'name')
  ),
  used as (
    select x.id, n.night::date as night,
      coalesce((select sum(bi.rooms) from public.booking_items bi join public.bookings b on b.id = bi.booking_id
                 where bi.room_type_id = x.id
                   and b.status in ('confirmed', 'checked_in', 'completed', 'cancel_requested')
                   and b.check_in <= n.night and b.check_out > n.night), 0)
      + coalesce((select sum(ho.rooms) from public.holds ho
                   where ho.room_type_id = x.id and ho.status = 'active' and ho.expires_at > now()
                     and ho.from_date <= n.night and ho.to_date > n.night), 0) as rooms
      from x
      cross join lateral generate_series(
        public.today_ist()::timestamp,
        greatest(public.today_ist(),
          (select max(b.check_out) - 1 from public.booking_items bi join public.bookings b on b.id = bi.booking_id
            where bi.room_type_id = x.id),
          (select max(ho.to_date) - 1 from public.holds ho where ho.room_type_id = x.id))::timestamp,
        interval '1 day') n(night)
  ),
  peak as (
    select distinct on (id) id, night, rooms from used where rooms > 0 order by id, rooms desc, night
  )
  select coalesce(jsonb_agg(jsonb_build_object('resort', x.resort, 'room', x.room, 'sheet', x.new_count,
                                               'booked', p.rooms, 'night', p.night) order by x.resort, x.room), '[]')
    from x join peak p on p.id = x.id
   where x.new_count < p.rooms
$$;

-- One Sync = catalog + sheet counts in ONE transaction (as in 0015), now with p_keep: rooms whose row is broken keep
-- their last counts from the hotel's month sheet too.
drop function if exists public.sync_all(jsonb, jsonb, jsonb, text[], jsonb, text, text);
create or replace function public.sync_all(p_hotels jsonb, p_rooms jsonb, p_taken jsonb, p_replace text[], p_sheets jsonb,
                                           p_source text default null, p_message text default null, p_keep jsonb default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  run  jsonb;
  over jsonb;
  bad  text;
  msg  text;
  base text;
begin
  run := public.sync_catalog(p_hotels, p_rooms, p_source, p_message, p_keep);
  base := run ->> 'message';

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
   where st.room_type_id = r.id and r.hotel_id = h.id and h.slug = any(coalesce(p_replace, '{}'))
     and not exists (select 1 from jsonb_array_elements(coalesce(p_keep -> 'rooms', '[]'::jsonb)) k
                      where k ->> 'hotel_slug' = h.slug and public.norm_name(k ->> 'name') = public.norm_name(r.name));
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
    msg := concat_ws(' · ', msg, base);
    update public.sync_runs set message = left(msg, 2000)
     where id = (select id from public.sync_runs order by at desc, id desc limit 1);
    run := run || jsonb_build_object('message', msg);
  end if;

  return run || jsonb_build_object('overbooked', over,
    'taken', (select count(*) from public.sheet_taken st join public.room_types r on r.id = st.room_type_id
                join public.hotels h on h.id = r.hotel_id where h.slug = any(coalesce(p_replace, '{}'))));
end $$;
revoke execute on function public.sync_all(jsonb, jsonb, jsonb, text[], jsonb, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.sync_all(jsonb, jsonb, jsonb, text[], jsonb, text, text, jsonb) to service_role;
