-- seed-demo.sql: extra SAMPLE resorts for local development only (LOCAL_DB mode). Names and prices are made up.
-- Loaded after seed.sql. Not used by the tests and never run against a real database.
-- Shapes follow what Dandeli resorts really sell: cottages, deluxe rooms, dormitories and camping tents.

insert into public.hotels (id, slug, name, status, area, description, check_in_time, check_out_time,
                           amenities, cancellation_policy, house_rules, commission_pct)
values
  ('11111111-1111-4111-8111-000000000004', 'hornbill-river-resort', 'Hornbill River Resort', 'live', 'Ganeshgudi',
   'Large riverside resort for families and groups. Deluxe rooms, cottages and two dormitories.', '12:00', '10:00',
   array['River view', 'All meals', 'Pool', 'Campfire', 'Parking', 'Indoor games'],
   'Free cancellation till 7 days before check-in. After that, 50% refund.',
   'Photo ID for every adult. Dormitories are booked as a whole unit.', 15),
  ('11111111-1111-4111-8111-000000000005', 'supa-backwater-camp', 'Supa Backwater Camp', 'live', 'Supa',
   'Camping tents and pool-view rooms beside the Supa backwaters. Good for friends and college groups.', '13:00', '11:00',
   array['Backwater view', 'All meals', 'Pool', 'Campfire', 'Parking'],
   'Free cancellation till 7 days before check-in. After that, 50% refund.',
   'Photo ID for every adult. No loud music after 10 pm.', 15),
  ('11111111-1111-4111-8111-000000000006', 'pepper-trail-homestay', 'Pepper Trail Homestay', 'live', 'Jagalbet',
   'A quiet four-room homestay inside a spice farm. Home-cooked food.', '13:00', '11:00',
   array['Farm stay', 'Breakfast included', 'Parking', 'Wi-Fi'],
   'Free cancellation till 7 days before check-in. After that, 50% refund.',
   'Photo ID for every adult. Vegetarian kitchen.', 15);

insert into public.room_types (id, hotel_id, name, room_count, max_guests, weekday_price_paise, weekend_price_paise,
                               extra_adult_paise, meals, sort_order)
values
  ('22222222-2222-4222-8222-000000000041', '11111111-1111-4111-8111-000000000004', 'Deluxe room',      24, 3,  360000,  420000, 70000, 'All meals', 1),
  ('22222222-2222-4222-8222-000000000042', '11111111-1111-4111-8111-000000000004', 'Premium cottage',  12, 4,  520000,  610000, 70000, 'All meals', 2),
  ('22222222-2222-4222-8222-000000000043', '11111111-1111-4111-8111-000000000004', 'Dormitory (14 beds)', 1, 14, 1540000, 1820000, 0, 'All meals', 3),
  ('22222222-2222-4222-8222-000000000044', '11111111-1111-4111-8111-000000000004', 'Dormitory (8 beds)',  1, 8,   880000, 1040000, 0, 'All meals', 4),
  ('22222222-2222-4222-8222-000000000051', '11111111-1111-4111-8111-000000000005', 'Camping tent',     14, 2,  240000,  290000, 0, 'All meals', 1),
  ('22222222-2222-4222-8222-000000000052', '11111111-1111-4111-8111-000000000005', 'Pool-view room',    2, 5,  650000,  760000, 80000, 'All meals', 2),
  ('22222222-2222-4222-8222-000000000053', '11111111-1111-4111-8111-000000000005', 'Deluxe room',       4, 9,  990000, 1170000, 0, 'All meals', 3),
  ('22222222-2222-4222-8222-000000000061', '11111111-1111-4111-8111-000000000006', 'Garden room',       4, 3,  280000,  330000, 50000, 'Breakfast included', 1);

-- A wedding has taken the whole of Hornbill for three nights: shows "Sold out on these dates" in search.
insert into public.blocks (client_op_id, hotel_id, room_type_id, kind, from_date, to_date, rooms, note)
values ('55555555-5555-4555-8555-000000000004', '11111111-1111-4111-8111-000000000004', null, 'closure',
        '2026-11-27', '2026-11-30', null, 'Whole resort booked for a wedding');
