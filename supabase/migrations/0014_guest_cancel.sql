-- Guest asks to cancel from the booking page. Needs the booking code + secret token, like every guest lookup.
-- Only asks: the owner still decides and sets the refund (cancel_booking). Returns 'ok' or a short reason.
create or replace function public.guest_request_cancel(p_code text, p_token uuid, p_reason text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare b public.bookings;
begin
  if p_reason is null or length(btrim(p_reason)) = 0 then return 'bad_reason'; end if;
  if length(btrim(p_reason)) > 300 then return 'too_long'; end if;
  select * into b from public.bookings where code = p_code and access_token = p_token;
  if not found then return 'not_found'; end if;
  if b.status = 'cancel_requested' then return 'already_requested'; end if;
  if b.status not in ('confirmed', 'checked_in') then return 'cannot_cancel'; end if;
  perform public.request_cancel(b.id, 'Guest: ' || btrim(p_reason));
  return 'ok';
end $$;
revoke all on function public.guest_request_cancel(text, uuid, text) from public, anon, authenticated;
grant execute on function public.guest_request_cancel(text, uuid, text) to service_role;
