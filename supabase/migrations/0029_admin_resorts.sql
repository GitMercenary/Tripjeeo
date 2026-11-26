-- Admin "Resorts" page: the owner edits resorts, rooms, prices, season prices and photos on the website.
--
-- The website wins: once a resort is saved from the admin, hotels.managed_on_site = true and the Google Sheet Sync no
-- longer changes that resort or its rooms (it does not hide it or switch its rooms off when it is missing from the
-- sheet either). The hotel's month sheet is still read for rooms taken (walk-ins), for rooms whose names still match.

alter table public.hotels add column if not exists managed_on_site boolean not null default false;

-- ------------------------------------------------------------ Sync leaves website-managed resorts alone
-- The sheet functions keep their bodies (renamed *_sheet); these wrappers take the managed resorts out first.

create or replace function public.managed_slugs() returns text[]
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(slug), '{}') from public.hotels where managed_on_site
$$;
revoke all on function public.managed_slugs() from public, anon, authenticated;

-- p_keep plus every managed resort and its rooms, so the sheet never hides them or switches them off.
create or replace function public.keep_managed(p_keep jsonb) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'hotels', coalesce(p_keep -> 'hotels', '[]'::jsonb)
              || coalesce((select jsonb_agg(slug) from public.hotels where managed_on_site), '[]'::jsonb),
    'rooms',  coalesce(p_keep -> 'rooms', '[]'::jsonb)
              || coalesce((select jsonb_agg(jsonb_build_object('hotel_slug', h.slug, 'name', r.name))
                             from public.room_types r join public.hotels h on h.id = r.hotel_id
                            where h.managed_on_site), '[]'::jsonb))
$$;
revoke all on function public.keep_managed(jsonb) from public, anon, authenticated;

-- Rows of the sheet whose resort (key = 'slug' or 'hotel_slug') is not managed on the website.
create or replace function public.drop_managed(p_rows jsonb, p_key text) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb)
    from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) x
   where not ((x ->> p_key) = any(public.managed_slugs()))
$$;
revoke all on function public.drop_managed(jsonb, text) from public, anon, authenticated;

alter function public.sync_all(jsonb, jsonb, jsonb, text[], jsonb, text, text, jsonb) rename to sync_all_sheet;
alter function public.sync_removal_conflicts(jsonb, jsonb, jsonb) rename to sync_removal_conflicts_sheet;
alter function public.sync_room_conflicts(jsonb) rename to sync_room_conflicts_sheet;
revoke all on function public.sync_all_sheet(jsonb, jsonb, jsonb, text[], jsonb, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.sync_removal_conflicts_sheet(jsonb, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.sync_room_conflicts_sheet(jsonb) from public, anon, authenticated;

create or replace function public.sync_all(p_hotels jsonb, p_rooms jsonb, p_taken jsonb, p_replace text[], p_sheets jsonb,
                                           p_source text default null, p_message text default null, p_keep jsonb default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_taken jsonb;
  v_hotels jsonb := public.drop_managed(p_hotels, 'slug');
begin
  -- Walk-in counts of a managed resort are still read, but only for rooms that exist under the same name.
  select coalesce(jsonb_agg(x), '[]'::jsonb) into v_taken
    from jsonb_array_elements(coalesce(p_taken, '[]'::jsonb)) x
   where not ((x ->> 'hotel_slug') = any(public.managed_slugs()))
      or exists (select 1 from public.room_types r join public.hotels h on h.id = r.hotel_id
                  where h.slug = x ->> 'hotel_slug' and r.name = x ->> 'room');
  -- Every resort in the sheet is managed on the website: nothing for the sheet to change.
  if jsonb_array_length(v_hotels) = 0 and jsonb_array_length(coalesce(p_hotels, '[]'::jsonb)) > 0 then
    insert into public.sync_runs (ok, source, hotels, rooms, hidden, message)
    values (true, p_source, 0, 0, 0, 'Every resort in the sheet is edited on the website, so the sheet changed nothing.');
    return jsonb_build_object('ok', true, 'at', now(), 'hotels', 0, 'rooms', 0, 'hidden', 0,
                              'message', 'Every resort in the sheet is edited on the website, so the sheet changed nothing.');
  end if;
  return public.sync_all_sheet(v_hotels, public.drop_managed(p_rooms, 'hotel_slug'), v_taken, p_replace,
                               p_sheets, p_source, p_message, public.keep_managed(p_keep));
end $$;
revoke execute on function public.sync_all(jsonb, jsonb, jsonb, text[], jsonb, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.sync_all(jsonb, jsonb, jsonb, text[], jsonb, text, text, jsonb) to service_role;

create or replace function public.sync_removal_conflicts(p_hotels jsonb, p_rooms jsonb, p_keep jsonb default null) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select public.sync_removal_conflicts_sheet(public.drop_managed(p_hotels, 'slug'), public.drop_managed(p_rooms, 'hotel_slug'),
                                             public.keep_managed(p_keep))
$$;
revoke all on function public.sync_removal_conflicts(jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.sync_removal_conflicts(jsonb, jsonb, jsonb) to service_role;

create or replace function public.sync_room_conflicts(p_rooms jsonb) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select public.sync_room_conflicts_sheet(public.drop_managed(p_rooms, 'hotel_slug'))
$$;
revoke all on function public.sync_room_conflicts(jsonb) from public, anon, authenticated;
grant execute on function public.sync_room_conflicts(jsonb) to service_role;

-- ------------------------------------------------------------ reads for the admin

-- Every resort (any status) with its room count and lowest weekday price.
create or replace function public.admin_resorts() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_owner();
  return (select coalesce(jsonb_agg(x order by x ->> 'name'), '[]'::jsonb) from (
    select jsonb_build_object('id', h.id, 'slug', h.slug, 'name', h.name, 'status', h.status, 'area', h.area,
             'managed', h.managed_on_site, 'photo', h.photos -> 0,
             'rooms', (select count(*) from public.room_types r where r.hotel_id = h.id and r.is_active),
             'from_paise', (select min(r.weekday_price_paise) from public.room_types r where r.hotel_id = h.id and r.is_active)) x
      from public.hotels h) t);
end $$;
revoke all on function public.admin_resorts() from public, anon;
grant execute on function public.admin_resorts() to authenticated, service_role;

-- One resort with all its rooms (on and off) and their season prices.
create or replace function public.admin_resort(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_owner();
  return (select to_jsonb(h) - 'created_at' - 'updated_at' || jsonb_build_object('rooms', (
      select coalesce(jsonb_agg(to_jsonb(r) - 'created_at' - 'updated_at' || jsonb_build_object(
               'rates', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'from_date', o.from_date, 'to_date', o.to_date,
                                                                       'price_paise', o.price_paise, 'label', o.label)
                                                    order by o.from_date), '[]'::jsonb)
                           from public.rate_overrides o where o.room_type_id = r.id),
               'booked', exists (select 1 from public.booking_items bi where bi.room_type_id = r.id)
                         or exists (select 1 from public.holds ho where ho.room_type_id = r.id))
             order by r.sort_order, r.name), '[]'::jsonb)
        from public.room_types r where r.hotel_id = h.id))
    from public.hotels h where h.id = p_id);
end $$;
revoke all on function public.admin_resort(uuid) from public, anon;
grant execute on function public.admin_resort(uuid) to authenticated, service_role;

-- ------------------------------------------------------------ writes for the admin

-- Clean list of photos: [{url, alt}] with a web or site path url.
create or replace function public.clean_photos(p jsonb) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_agg(jsonb_build_object('url', x ->> 'url', 'alt', nullif(left(trim(coalesce(x ->> 'alt', '')), 200), ''))), '[]'::jsonb)
    from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) x
   where (x ->> 'url') ~ '^(https://|/)[^\s"<>]+$' and length(x ->> 'url') <= 1000
$$;

-- Create (p_id null) or update a resort. Returns its id. From now on Sync leaves it alone (managed_on_site).
create or replace function public.admin_save_resort(p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id   uuid;
  v_name text := trim(coalesce(p ->> 'name', ''));
  v_slug text;
  n      integer := 1;
begin
  perform public.assert_owner();
  perform set_config('app.actor', 'admin:resorts', true);
  perform public.set_action(case when p_id is null then 'resort.create' else 'resort.update' end);
  if length(v_name) < 2 or length(v_name) > 80 then raise exception 'bad_name' using errcode = 'P0001'; end if;
  if coalesce(p ->> 'status', 'live') not in ('draft', 'hidden', 'live', 'paused') then raise exception 'bad_status' using errcode = 'P0001'; end if;

  if p_id is null then
    v_slug := trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
    if v_slug = '' then v_slug := 'resort'; end if;
    while exists (select 1 from public.hotels where slug = case when n = 1 then v_slug else v_slug || '-' || n end) loop n := n + 1; end loop;
    if n > 1 then v_slug := v_slug || '-' || n; end if;
    insert into public.hotels (slug, name, status, managed_on_site) values (v_slug, v_name, 'draft', true) returning id into v_id;
  else
    v_id := p_id;
    if not exists (select 1 from public.hotels where id = v_id) then raise exception 'not_found' using errcode = 'P0001'; end if;
  end if;

  update public.hotels set
    name = v_name,
    status = coalesce(p ->> 'status', 'live')::public.hotel_status,
    area = nullif(left(trim(coalesce(p ->> 'area', '')), 60), ''),
    address = nullif(left(trim(coalesce(p ->> 'address', '')), 300), ''),
    description = nullif(left(trim(coalesce(p ->> 'description', '')), 3000), ''),
    check_in_time = coalesce(nullif(p ->> 'check_in_time', '')::time, '13:00'),
    check_out_time = coalesce(nullif(p ->> 'check_out_time', '')::time, '11:00'),
    amenities = coalesce((select array_agg(distinct left(trim(a), 60)) from jsonb_array_elements_text(coalesce(p -> 'amenities', '[]'::jsonb)) a
                           where trim(a) <> ''), '{}'),
    cancellation_policy = nullif(left(trim(coalesce(p ->> 'cancellation_policy', '')), 2000), ''),
    house_rules = nullif(left(trim(coalesce(p ->> 'house_rules', '')), 2000), ''),
    contact_phone = nullif(left(trim(coalesce(p ->> 'contact_phone', '')), 20), ''),
    maps_url = nullif(left(trim(coalesce(p ->> 'maps_url', '')), 500), ''),
    lat = nullif(p ->> 'lat', '')::numeric, lng = nullif(p ->> 'lng', '')::numeric,
    commission_pct = coalesce(nullif(p ->> 'commission_pct', '')::numeric, 0),
    photos = case when p ? 'photos' then public.clean_photos(p -> 'photos') else photos end,
    managed_on_site = true
  where id = v_id;
  return v_id;
end $$;
revoke all on function public.admin_save_resort(uuid, jsonb) from public, anon;
grant execute on function public.admin_save_resort(uuid, jsonb) to authenticated, service_role;

-- Create (p_id null) or update a room type of a resort. Prices are in paise. The room count can't go below rooms
-- already booked or held on any coming night.
create or replace function public.admin_save_room(p_hotel uuid, p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id    uuid;
  v_name  text := trim(coalesce(p ->> 'name', ''));
  v_count integer := (p ->> 'room_count')::integer;
  v_wd    integer := (p ->> 'weekday_price_paise')::integer;
  v_we    integer := coalesce(nullif(p ->> 'weekend_price_paise', '')::integer, (p ->> 'weekday_price_paise')::integer);
  v_used  integer;
begin
  perform public.assert_owner();
  perform set_config('app.actor', 'admin:resorts', true);
  perform public.set_action(case when p_id is null then 'room.create' else 'room.update' end);
  if not exists (select 1 from public.hotels where id = p_hotel) then raise exception 'not_found' using errcode = 'P0001'; end if;
  if length(v_name) < 2 or length(v_name) > 80 then raise exception 'bad_name' using errcode = 'P0001'; end if;
  if v_count is null or v_count < 0 or v_count > 500 then raise exception 'bad_count' using errcode = 'P0001'; end if;
  if v_wd is null or v_wd < 0 or v_we < 0 or v_wd > 100000000 or v_we > 100000000 then raise exception 'bad_price' using errcode = 'P0001'; end if;
  if exists (select 1 from public.room_types where hotel_id = p_hotel and lower(name) = lower(v_name) and id is distinct from p_id) then
    raise exception 'duplicate_room' using errcode = 'P0001';
  end if;

  if p_id is not null then
    if not exists (select 1 from public.room_types where id = p_id and hotel_id = p_hotel) then raise exception 'not_found' using errcode = 'P0001'; end if;
    -- Most rooms in use on any night from today (online bookings + holds + the hotel's own sheet).
    select coalesce(max(used), 0) into v_used from (
      select n.night, coalesce((select sum(bi.rooms) from public.booking_items bi join public.bookings b on b.id = bi.booking_id
                                 where bi.room_type_id = p_id and b.status in ('confirmed', 'checked_in', 'cancel_requested')
                                   and b.check_in <= n.night and b.check_out > n.night), 0)
                    + coalesce((select sum(ho.rooms) from public.holds ho where ho.room_type_id = p_id and ho.status = 'active'
                                   and ho.expires_at > now() and ho.from_date <= n.night and ho.to_date > n.night), 0) as used
        from generate_series(public.today_ist(), public.today_ist() + 400, interval '1 day') n(night)) t;
    if v_count < v_used then raise exception 'count_below_booked' using errcode = 'P0001', detail = v_used::text; end if;
    v_id := p_id;
  else
    insert into public.room_types (hotel_id, name, room_count, weekday_price_paise, weekend_price_paise, sort_order)
    values (p_hotel, v_name, v_count, v_wd, v_we, coalesce((select max(sort_order) + 1 from public.room_types where hotel_id = p_hotel), 0))
    returning id into v_id;
  end if;

  update public.room_types set
    name = v_name, room_count = v_count, weekday_price_paise = v_wd, weekend_price_paise = v_we,
    extra_adult_paise = greatest(coalesce(nullif(p ->> 'extra_adult_paise', '')::integer, 0), 0),
    max_guests = greatest(least(coalesce(nullif(p ->> 'max_guests', '')::integer, 2), 30), 1),
    meals = nullif(left(trim(coalesce(p ->> 'meals', '')), 80), ''),
    description = nullif(left(trim(coalesce(p ->> 'description', '')), 500), ''),
    is_active = coalesce((p ->> 'is_active')::boolean, true),
    photos = case when p ? 'photos' then public.clean_photos(p -> 'photos') else photos end
  where id = v_id;
  update public.hotels set managed_on_site = true where id = p_hotel;
  return v_id;
end $$;
revoke all on function public.admin_save_room(uuid, uuid, jsonb) from public, anon;
grant execute on function public.admin_save_room(uuid, uuid, jsonb) to authenticated, service_role;

-- A room type can only be deleted when it was never booked or held; otherwise switch it off.
create or replace function public.admin_delete_room(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_owner();
  perform set_config('app.actor', 'admin:resorts', true);
  perform public.set_action('room.delete');
  if exists (select 1 from public.booking_items where room_type_id = p_id) or exists (select 1 from public.holds where room_type_id = p_id) then
    raise exception 'room_in_use' using errcode = 'P0001';
  end if;
  delete from public.sheet_taken where room_type_id = p_id;
  delete from public.room_types where id = p_id;
end $$;
revoke all on function public.admin_delete_room(uuid) from public, anon;
grant execute on function public.admin_delete_room(uuid) to authenticated, service_role;

-- Season / peak price for a date range (to_date exclusive, as in rate_overrides).
create or replace function public.admin_save_rate(p_room uuid, p_from date, p_to date, p_price integer, p_label text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  perform public.assert_owner();
  perform set_config('app.actor', 'admin:resorts', true);
  perform public.set_action('rate.create');
  if p_from is null or p_to is null or p_to <= p_from then raise exception 'invalid_dates' using errcode = 'P0001'; end if;
  if p_price is null or p_price < 0 or p_price > 100000000 then raise exception 'bad_price' using errcode = 'P0001'; end if;
  insert into public.rate_overrides (room_type_id, from_date, to_date, price_paise, label)
  values (p_room, p_from, p_to, p_price, nullif(left(trim(coalesce(p_label, '')), 60), '')) returning id into v_id;
  update public.hotels set managed_on_site = true where id = (select hotel_id from public.room_types where id = p_room);
  return v_id;
end $$;
revoke all on function public.admin_save_rate(uuid, date, date, integer, text) from public, anon;
grant execute on function public.admin_save_rate(uuid, date, date, integer, text) to authenticated, service_role;

create or replace function public.admin_delete_rate(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_owner();
  perform set_config('app.actor', 'admin:resorts', true);
  perform public.set_action('rate.delete');
  delete from public.rate_overrides where id = p_id;
end $$;
revoke all on function public.admin_delete_rate(uuid) from public, anon;
grant execute on function public.admin_delete_rate(uuid) to authenticated, service_role;

-- Give the resort back to the Google Sheet: the next Sync overwrites it from the sheet again.
create or replace function public.admin_release_resort(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_owner();
  update public.hotels set managed_on_site = false where id = p_id;
end $$;
revoke all on function public.admin_release_resort(uuid) from public, anon;
grant execute on function public.admin_release_resort(uuid) to authenticated, service_role;

-- Photo uploads (production): a public bucket for resort and room photos. Skipped where Storage is not installed.
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public) values ('resort-photos', 'resort-photos', true) on conflict (id) do nothing;
  end if;
end $$;
