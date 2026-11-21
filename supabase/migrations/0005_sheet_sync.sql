-- 0005_sheet_sync.sql: resorts + rooms come from the owner's Google Sheet ("Sync" button in /admin).
-- The sheet is the source of truth for the catalog: name, area, text, amenities, photos, rooms, prices.
-- Never deletes: bookings point at these rows. A resort missing from the sheet is hidden, a room is switched off.
-- The sheet holds NO guest data. Guests, bookings and payments live only in the database.

create table public.sync_runs (
  id       bigint generated always as identity primary key,
  at       timestamptz not null default now(),
  ok       boolean not null,
  source   text,                 -- 'google-sheet' or 'demo-csv'
  hotels   integer not null default 0,
  rooms    integer not null default 0,
  hidden   integer not null default 0,   -- resorts / rooms switched off because they left the sheet
  message  text,                 -- error, or warnings about skipped rows
  actor    uuid default auth.uid()
);
create index sync_runs_at_idx on public.sync_runs(at desc);
alter table public.sync_runs enable row level security;
revoke all on public.sync_runs from anon, authenticated;
grant select on public.sync_runs to authenticated;
create policy sync_runs_read on public.sync_runs for select to authenticated using (public.is_owner_or_staff());

-- p_hotels: [{slug, name, status, area, description, lat, lng, check_in_time, check_out_time, amenities[],
--             cancellation_policy, house_rules, photos[{url,alt}], commission_pct}]
-- p_rooms:  [{hotel_slug, name, description, room_count, max_guests, weekday_price_paise, weekend_price_paise,
--             extra_adult_paise, meals, photos[{url,alt}], sort_order, is_active}]
-- One transaction: either the whole sheet lands or nothing changes.
create or replace function public.sync_catalog(p_hotels jsonb, p_rooms jsonb, p_source text default null, p_message text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  n_hotels integer;
  n_rooms  integer;
  n_hidden integer := 0;
  n        integer;
  run_at   timestamptz;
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

  -- Live resorts that are no longer in the sheet stop showing to guests.
  update public.hotels set status = 'hidden'
   where status = 'live' and slug not in (select x ->> 'slug' from jsonb_array_elements(p_hotels) x);
  get diagnostics n = row_count; n_hidden := n_hidden + n;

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

  -- Rooms of a synced resort that left the sheet are no longer sold.
  update public.room_types r set is_active = false
    from public.hotels h
   where h.id = r.hotel_id and r.is_active
     and h.slug in (select x ->> 'slug' from jsonb_array_elements(p_hotels) x)
     and not exists (select 1 from jsonb_array_elements(coalesce(p_rooms, '[]')) y
                      where y ->> 'hotel_slug' = h.slug and y ->> 'name' = r.name);
  get diagnostics n = row_count; n_hidden := n_hidden + n;

  insert into public.sync_runs (ok, source, hotels, rooms, hidden, message)
  values (true, p_source, n_hotels, n_rooms, n_hidden, p_message)
  returning at into run_at;

  return jsonb_build_object('ok', true, 'at', run_at, 'hotels', n_hotels, 'rooms', n_rooms, 'hidden', n_hidden, 'message', p_message);
end $$;

-- A sync that failed before reaching the database (sheet unreachable, bad rows) is still shown in the admin.
create or replace function public.log_sync_failure(p_source text, p_message text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_owner();
  insert into public.sync_runs (ok, source, message) values (false, p_source, left(p_message, 2000));
end $$;

-- Latest run + latest successful run, for "Last synced …" in the admin.
create or replace function public.sync_status() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'last',    (select to_jsonb(s) from public.sync_runs s order by at desc, id desc limit 1),
    'last_ok', (select to_jsonb(s) from public.sync_runs s where ok order by at desc, id desc limit 1))
$$;

revoke execute on function public.sync_catalog(jsonb, jsonb, text, text), public.log_sync_failure(text, text), public.sync_status()
  from public, anon, authenticated;
grant execute on function public.sync_catalog(jsonb, jsonb, text, text), public.log_sync_failure(text, text), public.sync_status()
  to service_role;
