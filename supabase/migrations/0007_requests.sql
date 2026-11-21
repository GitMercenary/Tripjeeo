-- Car and bike requests from the booking confirmed page. A request is not a booking: no payment, the team calls back with a price.
-- car_request already exists on bookings ({seats: 5|7, from, when}); bike_request is new ({bikes, days, pickup}).

alter table public.bookings add column if not exists bike_request jsonb;

-- What the guest has already asked for (shown on the booking page). Needs the booking code + secret token.
create or replace function public.guest_requests(p_code text, p_token uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('car', b.car_request, 'bike', b.bike_request, 'status', b.status)
    from public.bookings b where b.code = p_code and b.access_token = p_token
$$;

-- One request of each kind per booking, only after payment. Returns:
--   ok · not_found · not_confirmed · already_requested · bad_details · bad_kind
create or replace function public.guest_add_request(p_code text, p_token uuid, p_kind text, p_details jsonb) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  b      public.bookings;
  v_seats integer;
  v_bikes integer;
  v_days  integer;
  v_from  text := btrim(coalesce(p_details->>'from', ''));
  v_when  text := btrim(coalesce(p_details->>'when', ''));
  v_pick  text := btrim(coalesce(p_details->>'pickup', ''));
begin
  if p_kind not in ('car', 'bike') then return 'bad_kind'; end if;
  select * into b from public.bookings where code = p_code and access_token = p_token for update;
  if not found then return 'not_found'; end if;
  if b.status not in ('confirmed', 'checked_in') then return 'not_confirmed'; end if;

  if p_kind = 'car' then
    if b.car_request is not null then return 'already_requested'; end if;
    begin v_seats := (p_details->>'seats')::integer; exception when others then return 'bad_details'; end;
    if v_seats not in (5, 7) or v_from = '' or length(v_from) > 80 or length(v_when) > 60 then return 'bad_details'; end if;
    update public.bookings set car_request = jsonb_build_object('seats', v_seats, 'from', v_from, 'when', v_when, 'at', now()) where id = b.id;
  else
    if b.bike_request is not null then return 'already_requested'; end if;
    begin
      v_bikes := (p_details->>'bikes')::integer;
      v_days := (p_details->>'days')::integer;
    exception when others then return 'bad_details'; end;
    if v_bikes not between 1 and 10 or v_days not between 1 and 14 or length(v_pick) > 60 then return 'bad_details'; end if;
    update public.bookings set bike_request = jsonb_build_object('bikes', v_bikes, 'days', v_days, 'pickup', v_pick, 'at', now()) where id = b.id;
  end if;
  return 'ok';
end $$;

revoke execute on function public.guest_requests(text, uuid), public.guest_add_request(text, uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.guest_requests(text, uuid), public.guest_add_request(text, uuid, text, jsonb) to service_role;
