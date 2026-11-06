-- seed.sql: SAMPLE data from the mockups (hotel names, prices, guests are not real).
-- Staff logins are NOT seeded: they need real auth.users rows (see docs/SETUP-ACCOUNTS.md §Bootstrap).

insert into public.hotels (id, slug, name, status, area, description, lat, lng, check_in_time, check_out_time,
                           amenities, cancellation_policy, house_rules, commission_pct)
values
  ('11111111-1111-4111-8111-000000000001', 'riverbend-cottages', 'Riverbend Cottages', 'live', 'Ganeshgudi',
   'Cottages on the Kali river with a pool and rafting nearby.', 15.247000, 74.590000, '13:00', '11:00',
   array['River view', 'Breakfast included', 'Free parking', 'Wi-Fi in lobby', 'Pool', 'Campfire'],
   'Free cancellation till 7 days before check-in. After that, 50% refund.',
   'Children under 6 stay free. Extra bed ₹800. Photo ID for every adult.', 15),
  ('11111111-1111-4111-8111-000000000002', 'kali-jungle-camp', 'Kali Jungle Camp', 'live', 'Kulgi',
   'Tents and a treehouse at the edge of the forest. Guided jungle walks.', 15.226000, 74.640000, '12:00', '10:00',
   array['Jungle walks', 'Meals included', 'Parking', 'Campfire'],
   'Free cancellation till 7 days before check-in. After that, 50% refund.',
   'No pets. Photo ID for every adult.', 15),
  ('11111111-1111-4111-8111-000000000003', 'teak-grove-villas', 'Teak Grove Villas', 'draft', 'Kulgi',
   'Private pool villas in a teak plantation.', 15.231000, 74.632000, '14:00', '11:00',
   array['Private pool', 'Kitchen', 'Parking'],
   'Free cancellation till 7 days before check-in. After that, no refund.', null, 15);

insert into public.room_types (id, hotel_id, name, room_count, max_guests, weekday_price_paise, weekend_price_paise,
                               extra_adult_paise, meals, sort_order)
values
  ('22222222-2222-4222-8222-000000000011', '11111111-1111-4111-8111-000000000001', 'River-view cottage', 8, 3, 420000, 520000, 80000, 'Breakfast included', 1),
  ('22222222-2222-4222-8222-000000000012', '11111111-1111-4111-8111-000000000001', 'Family cottage',     4, 5, 620000, 740000, 80000, 'Breakfast included', 2),
  ('22222222-2222-4222-8222-000000000013', '11111111-1111-4111-8111-000000000001', 'Tent by the river',  6, 2, 220000, 260000, 50000, 'Breakfast included', 3),
  ('22222222-2222-4222-8222-000000000021', '11111111-1111-4111-8111-000000000002', 'Jungle tent',        8, 2, 310000, 360000, 60000, 'All meals', 1),
  ('22222222-2222-4222-8222-000000000022', '11111111-1111-4111-8111-000000000002', 'Treehouse',          4, 3, 480000, 560000, 60000, 'All meals', 2),
  ('22222222-2222-4222-8222-000000000031', '11111111-1111-4111-8111-000000000003', 'Pool villa',         8, 4, 690000, 820000, 100000, null, 1);

-- Peak season 20 Dec – 2 Jan (to_date exclusive → 3 Jan)
insert into public.rate_overrides (room_type_id, from_date, to_date, price_paise, label) values
  ('22222222-2222-4222-8222-000000000011', '2026-12-20', '2027-01-03', 600000, 'Peak 20 Dec–2 Jan'),
  ('22222222-2222-4222-8222-000000000012', '2026-12-20', '2027-01-03', 850000, 'Peak 20 Dec–2 Jan');

insert into public.guests (id, full_name, phone, email) values
  ('33333333-3333-4333-8333-000000000001', 'Priya Nair', '+919800000001', 'priya@example.com'),
  ('33333333-3333-4333-8333-000000000002', 'Arjun Rao',  '+919800000002', null),
  ('33333333-3333-4333-8333-000000000003', 'Meena S',    '+919800000003', null);

insert into public.bookings (id, code, hotel_id, guest_id, status, source, check_in, check_out, adults,
                             arrival_window, total_paise, paid_paise, paid_at, confirmed_at)
values
  ('44444444-4444-4444-8444-000000000001', 'BK-2612-0381', '11111111-1111-4111-8111-000000000001',
   '33333333-3333-4333-8333-000000000001', 'confirmed', 'website', '2026-12-12', '2026-12-14', 2,
   '12 pm – 2 pm', 940000, 940000, now(), now()),
  ('44444444-4444-4444-8444-000000000002', 'BK-2612-0377', '11111111-1111-4111-8111-000000000001',
   '33333333-3333-4333-8333-000000000002', 'confirmed', 'website', '2026-12-12', '2026-12-13', 2,
   '2 pm – 5 pm', 520000, 520000, now(), now()),
  ('44444444-4444-4444-8444-000000000003', 'BK-2612-0390', '11111111-1111-4111-8111-000000000002',
   '33333333-3333-4333-8333-000000000003', 'confirmed', 'website', '2026-12-19', '2026-12-21', 2,
   null, 1340000, 1340000, now(), now());

-- 12 Dec 2026 is a Saturday → weekend price; 13 Dec Sunday → weekday.
insert into public.booking_items (booking_id, room_type_id, rooms, price_paise, nightly) values
  ('44444444-4444-4444-8444-000000000001', '22222222-2222-4222-8222-000000000011', 1, 940000,
   '[{"night":"2026-12-12","price_paise":520000},{"night":"2026-12-13","price_paise":420000}]'),
  ('44444444-4444-4444-8444-000000000002', '22222222-2222-4222-8222-000000000013', 2, 520000,
   '[{"night":"2026-12-12","price_paise":260000}]'),
  ('44444444-4444-4444-8444-000000000003', '22222222-2222-4222-8222-000000000021', 2, 1340000,
   '[{"night":"2026-12-19","price_paise":360000},{"night":"2026-12-20","price_paise":310000}]');

-- Walk-in block like the mockup (Kiran, 1 River-view, 12–13 Dec).
insert into public.blocks (client_op_id, hotel_id, room_type_id, kind, from_date, to_date, rooms, guest_name, note)
values ('55555555-5555-4555-8555-000000000001', '11111111-1111-4111-8111-000000000001',
        '22222222-2222-4222-8222-000000000011', 'walk_in', '2026-12-12', '2026-12-13', 1, 'Kiran', 'walk-in');

select setval('public.booking_code_seq', 1000);
