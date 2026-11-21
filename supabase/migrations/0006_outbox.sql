-- Message outbox: every WhatsApp message and email the system sends (or, in demo mode, would send) is saved here.
-- Demo: nothing leaves the building, the owner sees the messages on /admin/messages.
-- Live: the same rows become the send log (status sent / failed).

create table public.outbox (
  id           uuid primary key default gen_random_uuid(),
  at           timestamptz not null default now(),
  channel      text not null check (channel in ('whatsapp', 'email')),
  to_addr      text not null,
  template     text not null,
  subject      text,
  body         text not null,
  html         text,
  booking_code text,
  status       text not null default 'saved' check (status in ('saved', 'sent', 'failed'))
);
create index outbox_at_idx on public.outbox(at desc);

alter table public.outbox enable row level security;
create policy outbox_owner_read on public.outbox for select using (public.is_owner());

create or replace function public.outbox_add(
  p_channel text, p_to text, p_template text, p_subject text, p_body text, p_html text, p_code text, p_status text
) returns uuid
language sql security definer set search_path = public, pg_temp as $$
  insert into public.outbox (channel, to_addr, template, subject, body, html, booking_code, status)
  values (p_channel, p_to, p_template, p_subject, p_body, p_html, p_code, coalesce(p_status, 'saved'))
  returning id
$$;

create or replace function public.outbox_list(p_limit integer default 60) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(to_jsonb(o) order by o.at desc), '[]'::jsonb)
    from (select * from public.outbox order by at desc limit greatest(1, least(coalesce(p_limit, 60), 200))) o
$$;

-- Everything the messages need about a paid booking, found by its payment order.
create or replace function public.notify_data(p_order_id text) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'code', b.code, 'token', b.access_token, 'check_in', b.check_in, 'check_out', b.check_out,
    'total_paise', b.total_paise, 'paid_paise', b.paid_paise, 'car_request', b.car_request,
    'hotel', jsonb_build_object('name', h.name, 'area', h.area),
    'guest', jsonb_build_object('name', g.full_name, 'phone', g.phone, 'email', g.email),
    'rooms', coalesce((select jsonb_agg(jsonb_build_object('name', r.name, 'rooms', bi.rooms) order by r.sort_order, r.name)
                         from public.booking_items bi join public.room_types r on r.id = bi.room_type_id
                        where bi.booking_id = b.id), '[]'::jsonb),
    'desk_phones', coalesce((select jsonb_agg(p.phone) from public.profiles p
                              where p.hotel_id = b.hotel_id and p.is_active and p.phone is not null), '[]'::jsonb))
    from public.bookings b
    join public.hotels h on h.id = b.hotel_id
    join public.guests g on g.id = b.guest_id
   where b.razorpay_order_id = p_order_id
$$;

revoke execute on function public.outbox_add(text, text, text, text, text, text, text, text),
  public.outbox_list(integer), public.notify_data(text) from public, anon, authenticated;
grant execute on function public.outbox_add(text, text, text, text, text, text, text, text),
  public.outbox_list(integer), public.notify_data(text) to service_role;
