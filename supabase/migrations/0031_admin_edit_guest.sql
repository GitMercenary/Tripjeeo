-- Admin Bookings: the owner edits an active booking's guest details (name, phone, email, adults, children,
-- arrival time, note). When the booking is in the hotel's Google Sheet, an 'edit' job rewrites it there: the
-- "ONLINE · code · guest · n guests" boxes in the month tabs and the name / guests / phone of its lines in "Bookings".
-- Price, dates and rooms are NOT editable here (they would need a new price and maybe a refund).

alter table public.sheet_writes drop constraint if exists sheet_writes_kind_check;
alter table public.sheet_writes add constraint sheet_writes_kind_check check (kind in ('book', 'cancel', 'edit'));

create or replace function public.admin_edit_guest(p_booking uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  b        public.bookings;
  v_name   text := regexp_replace(btrim(coalesce(p ->> 'full_name', '')), '\s+', ' ', 'g');
  v_phone  text := btrim(coalesce(p ->> 'phone', ''));
  v_email  text := nullif(btrim(coalesce(p ->> 'email', '')), '');
  v_adults integer := nullif(p ->> 'adults', '')::integer;
  v_kids   integer := coalesce(nullif(p ->> 'children', '')::integer, 0);
  v_cap    integer;
  v_sheet  boolean := false;
begin
  perform public.assert_owner();
  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'booking_not_found' using errcode = 'P0001'; end if;
  if b.status not in ('confirmed', 'checked_in', 'cancel_requested') then raise exception 'not_editable' using errcode = 'P0001'; end if;
  if char_length(v_name) < 2 or char_length(v_name) > 80 then raise exception 'bad_name' using errcode = 'P0001'; end if;
  if v_phone !~ '^\+91[6-9][0-9]{9}$' then raise exception 'bad_phone' using errcode = 'P0001'; end if;
  if v_email is not null and (length(v_email) > 200 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'bad_email' using errcode = 'P0001'; end if;
  if v_adults is null or v_adults < 1 or v_kids < 0 then raise exception 'bad_guests' using errcode = 'P0001'; end if;
  -- Never more people than the booked rooms hold.
  select coalesce(sum(bi.rooms * rt.max_guests), 0) into v_cap
    from public.booking_items bi join public.room_types rt on rt.id = bi.room_type_id where bi.booking_id = b.id;
  if v_adults + v_kids > v_cap then raise exception 'too_many_guests' using errcode = 'P0001'; end if;

  perform public.set_action('booking.edit_guest');
  update public.guests set full_name = v_name, phone = v_phone, email = v_email where id = b.guest_id;
  update public.bookings set adults = v_adults, children = v_kids,
         arrival_window = nullif(left(btrim(coalesce(p ->> 'arrival_window', '')), 40), ''),
         notes = nullif(left(btrim(coalesce(p ->> 'notes', '')), 500), '')
   where id = b.id;

  -- Already (or about to be) in the hotel's sheet: rewrite it there. A booking that never goes to a sheet needs nothing.
  if exists (select 1 from public.sheet_writes w where w.booking_id = b.id and w.kind = 'book' and w.status <> 'skipped') then
    insert into public.sheet_writes (booking_id, kind) values (b.id, 'edit')
    on conflict (booking_id, kind) do update
      set status = 'pending', tries = 0, last_error = null, claimed_at = null, done_at = null, created_at = now();
    v_sheet := true;
  end if;
  return jsonb_build_object('ok', true, 'sheet', v_sheet);
end $$;
revoke all on function public.admin_edit_guest(uuid, jsonb) from public, anon;
grant execute on function public.admin_edit_guest(uuid, jsonb) to authenticated, service_role;

-- An edit (like a cancel) waits while its booking is still being written.
create or replace function public.sheet_jobs_claim(p_limit integer default 20) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare out jsonb;
begin
  -- One claim at a time, and one job per hotel sheet per claim, so two servers never write the same sheet together.
  perform pg_advisory_xact_lock(hashtext('sheet_jobs_claim'));
  with c as (
    select x.id from (select distinct on (coalesce(h.availability_sheet, w.id::text)) w.id, w.created_at
      from public.sheet_writes w
      join public.bookings b on b.id = w.booking_id
      join public.hotels h on h.id = b.hotel_id
     where (w.status in ('pending', 'failed') or (w.status = 'working' and w.claimed_at < now() - interval '5 minutes'))
       and w.tries < 20
       and not (w.kind in ('cancel', 'edit') and exists (
             select 1 from public.sheet_writes bw where bw.booking_id = w.booking_id and bw.kind = 'book'
                and bw.status = 'working' and bw.claimed_at >= now() - interval '5 minutes'))
       -- another server is writing this same hotel sheet right now
       and not exists (
             select 1 from public.sheet_writes o
               join public.bookings ob on ob.id = o.booking_id
               join public.hotels oh on oh.id = ob.hotel_id
              where o.id <> w.id and o.status = 'working' and o.claimed_at >= now() - interval '5 minutes'
                and h.availability_sheet is not null and oh.availability_sheet = h.availability_sheet)
     order by coalesce(h.availability_sheet, w.id::text), w.created_at) x
     order by x.created_at
     limit greatest(1, least(coalesce(p_limit, 20), 50))
  ), u as (
    update public.sheet_writes w set status = 'working', claimed_at = now(), tries = w.tries + 1
      from c where w.id = c.id
    returning w.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', u.id, 'kind', u.kind, 'tries', u.tries, 'claimed', u.claimed_at,
      'sheet', h.availability_sheet, 'hotel', h.name,
      'code', b.code, 'check_in', b.check_in, 'check_out', b.check_out, 'guests', b.adults + b.children,
      'guest_name', g.full_name, 'phone', g.phone, 'paid_paise', b.paid_paise,
      'booked_on', (b.created_at at time zone 'Asia/Kolkata')::date,
      'cancelled_on', (b.cancelled_at at time zone 'Asia/Kolkata')::date,
      'reason', (select r.reason from public.refunds r where r.booking_id = b.id order by r.created_at desc limit 1),
      'refund_paise', (select r.amount_paise from public.refunds r where r.booking_id = b.id order by r.created_at desc limit 1),
      'rooms', coalesce((select jsonb_agg(jsonb_build_object('name', rt.name, 'rooms', bi.rooms) order by rt.sort_order, rt.name)
                           from public.booking_items bi join public.room_types rt on rt.id = bi.room_type_id
                          where bi.booking_id = b.id), '[]'::jsonb),
      'hotel_rooms', coalesce((select jsonb_agg(jsonb_build_object('name', rt.name, 'room_count', rt.room_count))
                                 from public.room_types rt where rt.hotel_id = h.id), '[]'::jsonb)
    ) order by u.created_at), '[]'::jsonb)
    into out
    from u
    join public.bookings b on b.id = u.booking_id
    join public.hotels h on h.id = b.hotel_id
    join public.guests g on g.id = b.guest_id;
  return out;
end $$;
revoke execute on function public.sheet_jobs_claim(integer) from public, anon, authenticated;
grant execute on function public.sheet_jobs_claim(integer) to service_role;
