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
   'Photo ID for every adult. Vegetarian kitchen.', 15),
  ('11111111-1111-4111-8111-000000000007', 'kingfisher-bend-retreat', 'Kingfisher Bend Retreat', 'live', 'Ganeshgudi',
   'Wooden cottages on a bend of the Kali. Rafting point is a short walk away.', '12:00', '10:00',
   array['River view', 'All meals', 'Rafting nearby', 'Campfire', 'Parking'],
   'Free cancellation till 7 days before check-in. After that, 50% refund.',
   'Photo ID for every adult. Life jackets compulsory near the river.', 15),
  ('11111111-1111-4111-8111-000000000008', 'bamboo-canopy-camp', 'Bamboo Canopy Camp', 'live', 'Kulgi',
   'Tents and bamboo huts near the Kulgi nature camp. Bird walks every morning.', '13:00', '10:00',
   array['Jungle walks', 'Bird watching', 'All meals', 'Campfire'],
   'Free cancellation till 7 days before check-in. After that, 50% refund.',
   'No loud music. No plastic in the forest.', 15),
  ('11111111-1111-4111-8111-000000000009', 'dandeli-town-inn', 'Dandeli Town Inn', 'live', 'Dandeli town',
   'Clean, simple rooms in town. Handy for late arrivals and short stays.', '12:00', '11:00',
   array['AC rooms', 'Wi-Fi', 'Parking', 'Restaurant'],
   'Free cancellation till 3 days before check-in. After that, no refund.',
   'Photo ID for every adult.', 15),
  ('11111111-1111-4111-8111-000000000010', 'syntheri-rock-cottages', 'Syntheri Rock Cottages', 'live', 'Kumbarwada',
   'Stone cottages close to Syntheri Rocks, with a garden and a viewpoint trail.', '13:00', '11:00',
   array['Forest view', 'Breakfast included', 'Parking', 'Trekking'],
   'Free cancellation till 7 days before check-in. After that, 50% refund.',
   'Photo ID for every adult.', 15),
  ('11111111-1111-4111-8111-000000000011', 'kali-kayak-club', 'Kali Kayak Club', 'live', 'Ganeshgudi',
   'Adventure stay with kayaking, zip-line and river crossing included.', '12:00', '10:00',
   array['River view', 'Kayaking', 'All meals', 'Pool', 'Adventure games'],
   'Free cancellation till 7 days before check-in. After that, 50% refund.',
   'Activities depend on river level. Photo ID for every adult.', 15),
  ('11111111-1111-4111-8111-000000000012', 'areca-homestay', 'Areca Grove Homestay', 'live', 'Jagalbet',
   'Family-run homestay in an areca and pepper farm. Malnad home food.', '12:00', '11:00',
   array['Farm stay', 'All meals', 'Parking', 'Pet friendly'],
   'Free cancellation till 7 days before check-in. After that, 50% refund.',
   'Photo ID for every adult. Pets on a leash please.', 15),
  ('11111111-1111-4111-8111-000000000013', 'backwater-bluff-resort', 'Backwater Bluff Resort', 'live', 'Supa',
   'Hilltop rooms over the Supa reservoir. Big lawns, sunset deck and a pool.', '13:00', '11:00',
   array['Backwater view', 'Pool', 'All meals', 'Indoor games', 'Parking'],
   'Free cancellation till 7 days before check-in. After that, 50% refund.',
   'Photo ID for every adult.', 15),
  ('11111111-1111-4111-8111-000000000014', 'hornbill-nest-treehouses', 'Hornbill Nest Treehouses', 'live', 'Kulgi',
   'Four treehouses in old forest trees. Small, quiet and close to the hornbill trail.', '13:00', '10:00',
   array['Treehouse', 'Jungle walks', 'All meals', 'Bird watching'],
   'Free cancellation till 14 days before check-in. After that, no refund.',
   'Not for children under 8. No smoking in the treehouses.', 15),
  ('11111111-1111-4111-8111-000000000015', 'riverside-family-resort', 'Riverside Family Resort', 'live', 'Ambikanagar',
   'Large rooms for families with kids. Play area, pool and buffet meals.', '12:00', '10:00',
   array['Family rooms', 'Pool', 'Kids play area', 'All meals', 'Parking', 'Wi-Fi'],
   'Free cancellation till 7 days before check-in. After that, 50% refund.',
   'Photo ID for every adult.', 15),
  ('11111111-1111-4111-8111-000000000016', 'green-trail-hostel', 'Green Trail Hostel', 'live', 'Dandeli town',
   'Budget dorm beds and private rooms for backpackers. Common kitchen and bike hire.', '12:00', '10:00',
   array['Budget', 'Wi-Fi', 'Common kitchen', 'Bike hire'],
   'Free cancellation till 2 days before check-in. After that, no refund.',
   'Photo ID for every guest. Quiet hours 10 pm to 7 am.', 15);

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
  ('22222222-2222-4222-8222-000000000061', '11111111-1111-4111-8111-000000000006', 'Garden room',       4, 3,  280000,  330000, 50000, 'Breakfast included', 1),
  ('22222222-2222-4222-8222-000000000071', '11111111-1111-4111-8111-000000000007', 'River cottage',    10, 3,  450000,  540000, 70000, 'All meals', 1),
  ('22222222-2222-4222-8222-000000000072', '11111111-1111-4111-8111-000000000007', 'Family cottage',    4, 5,  640000,  760000, 70000, 'All meals', 2),
  ('22222222-2222-4222-8222-000000000081', '11111111-1111-4111-8111-000000000008', 'Jungle tent',      10, 2,  260000,  310000, 50000, 'All meals', 1),
  ('22222222-2222-4222-8222-000000000082', '11111111-1111-4111-8111-000000000008', 'Bamboo hut',        5, 3,  380000,  440000, 50000, 'All meals', 2),
  ('22222222-2222-4222-8222-000000000091', '11111111-1111-4111-8111-000000000009', 'Standard AC room', 12, 2,  180000,  220000, 40000, null, 1),
  ('22222222-2222-4222-8222-000000000092', '11111111-1111-4111-8111-000000000009', 'Family room',       4, 4,  280000,  330000, 40000, null, 2),
  ('22222222-2222-4222-8222-000000000101', '11111111-1111-4111-8111-000000000010', 'Stone cottage',     6, 3,  390000,  460000, 60000, 'Breakfast included', 1),
  ('22222222-2222-4222-8222-000000000111', '11111111-1111-4111-8111-000000000011', 'Adventure room',   12, 3,  480000,  580000, 80000, 'All meals', 1),
  ('22222222-2222-4222-8222-000000000112', '11111111-1111-4111-8111-000000000011', 'Group dorm (10 beds)', 1, 10, 1100000, 1300000, 0, 'All meals', 2),
  ('22222222-2222-4222-8222-000000000121', '11111111-1111-4111-8111-000000000012', 'Farm room',         3, 3,  300000,  350000, 50000, 'All meals', 1),
  ('22222222-2222-4222-8222-000000000131', '11111111-1111-4111-8111-000000000013', 'Lake-view room',   16, 3,  420000,  500000, 70000, 'All meals', 1),
  ('22222222-2222-4222-8222-000000000132', '11111111-1111-4111-8111-000000000013', 'Suite',             4, 4,  690000,  820000, 70000, 'All meals', 2),
  ('22222222-2222-4222-8222-000000000141', '11111111-1111-4111-8111-000000000014', 'Treehouse',         4, 2,  560000,  650000, 0, 'All meals', 1),
  ('22222222-2222-4222-8222-000000000151', '11111111-1111-4111-8111-000000000015', 'Family room',      14, 5,  520000,  610000, 70000, 'All meals', 1),
  ('22222222-2222-4222-8222-000000000152', '11111111-1111-4111-8111-000000000015', 'Deluxe room',      10, 3,  380000,  450000, 70000, 'All meals', 2),
  ('22222222-2222-4222-8222-000000000161', '11111111-1111-4111-8111-000000000016', 'Dorm bed',         20, 1,   60000,   75000, 0, null, 1),
  ('22222222-2222-4222-8222-000000000162', '11111111-1111-4111-8111-000000000016', 'Private room',      4, 2,  140000,  170000, 40000, null, 2);

-- Fuller demo details: how each place looks and feels, and everything it offers (made up, for the demo).
-- The first tags stay the headline ones (shown on cards); the extra ones fill "What this place offers".
update public.hotels h set description = d.about, amenities = h.amenities || d.extra
from (values
  ('riverbend-cottages', 'Red-roofed cottages sit in a mango grove right on the Kali. Mornings are misty and quiet, evenings are for the pool and a campfire by the water. Simple, clean and close to the rafting point.',
   array['Tea & coffee', 'Veg & non-veg food', 'Hot water', 'Ceiling fan', 'Towels & toiletries', 'Garden', 'Sit-out by the river', 'Rafting nearby', 'First aid', 'Power backup']),
  ('kali-jungle-camp', 'Canvas tents and a treehouse at the edge of the forest. You fall asleep to crickets and wake to hornbills. Rustic but comfortable, with a naturalist who leads the morning walks.',
   array['Tea & coffee', 'Veg & non-veg food', 'Hot water', 'Mosquito net', 'Hammocks', 'Bird watching', 'Naturalist guide', 'First aid', 'Power backup']),
  ('teak-grove-villas', 'Private pool villas in a teak plantation.', array['TV', 'Air conditioning', 'Hot water']),
  ('hornbill-river-resort', 'A big, lively riverside resort built for families and groups. Wide lawns, a large pool and a dining hall that serves buffet meals. Plenty of room to run around, and the river is a short walk away.',
   array['Buffet meals', 'Veg & non-veg food', 'TV', 'Air conditioning', 'Hot water', 'Towels & toiletries', 'Lawn', 'Kids play area', 'Rafting nearby', 'Laundry', '24-hour reception', 'CCTV', 'First aid', 'Power backup']),
  ('supa-backwater-camp', 'Tents and pool-view rooms beside the still Supa backwaters. Sunsets over the water, music by the campfire and long lazy afternoons by the pool. Loved by friends and college groups.',
   array['Tea & coffee', 'Veg & non-veg food', 'BBQ on request', 'Hot water', 'Towels & toiletries', 'Sunset point', 'Kayaking', 'Indoor games', 'First aid', 'Power backup']),
  ('pepper-trail-homestay', 'A family home with four rooms inside a pepper and spice farm. Slow mornings, home-cooked vegetarian food and walks through the plantation with the owners.',
   array['Home-cooked food', 'Pure veg kitchen', 'Tea & coffee', 'Hot water', 'Ceiling fan', 'Plantation walk', 'Garden', 'First aid']),
  ('kingfisher-bend-retreat', 'Wooden cottages with sit-outs on a quiet bend of the Kali. Kingfishers dive past the deck, and the rafting point is a five-minute walk. Warm, woody and peaceful.',
   array['Tea & coffee', 'Veg & non-veg food', 'Hot water', 'Towels & toiletries', 'Sit-out by the river', 'Hammocks', 'Bird watching', 'First aid', 'Power backup']),
  ('bamboo-canopy-camp', 'Bamboo huts and tents under tall trees near Kulgi. Earthy and simple, with a bird walk every morning and a campfire every night. Best for nature lovers.',
   array['Tea & coffee', 'Veg & non-veg food', 'Hot water', 'Mosquito net', 'Naturalist guide', 'Hammocks', 'First aid']),
  ('dandeli-town-inn', 'A clean, modern inn in the middle of Dandeli town. Bright AC rooms, a small restaurant downstairs and easy parking. Handy for late arrivals and short work trips.',
   array['TV', 'Air conditioning', 'Hot water', 'Towels & toiletries', 'Room service', '24-hour reception', 'Laundry', 'CCTV', 'Power backup']),
  ('syntheri-rock-cottages', 'Stone cottages in a hillside garden close to Syntheri Rocks. Cool, quiet rooms, a viewpoint trail from the gate and breakfast on the veranda.',
   array['Tea & coffee', 'Hot water', 'Ceiling fan', 'Towels & toiletries', 'Garden', 'Viewpoint trail', 'Sit-out', 'First aid']),
  ('kali-kayak-club', 'An adventure stay on the river with kayaks, a zip-line and a river crossing included. High energy by day, music and food by night. Great for friends who like to stay busy.',
   array['Buffet meals', 'Veg & non-veg food', 'Hot water', 'Towels & toiletries', 'Zip-line', 'River crossing', 'Life jackets & trained guides', 'Lockers', 'First aid', 'Power backup']),
  ('areca-homestay', 'A family-run homestay in an areca and pepper farm. Malnad meals cooked on a wood fire, a friendly dog and plenty of shade. Feels like staying with relatives.',
   array['Home-cooked food', 'Tea & coffee', 'Hot water', 'Ceiling fan', 'Plantation walk', 'Garden', 'First aid']),
  ('backwater-bluff-resort', 'Hilltop rooms looking over the Supa reservoir. Big lawns, a sunset deck and an infinity-style pool. Calm and a little upscale.',
   array['Buffet meals', 'Veg & non-veg food', 'TV', 'Air conditioning', 'Hot water', 'Towels & toiletries', 'Sunset point', 'Lawn', 'Room service', '24-hour reception', 'CCTV', 'First aid', 'Power backup']),
  ('hornbill-nest-treehouses', 'Four treehouses built into old forest trees. Small, private and very quiet, with the hornbill trail starting right below. A special stay for couples.',
   array['Tea & coffee', 'Veg & non-veg food', 'Hot water', 'Mosquito net', 'Private balcony', 'Naturalist guide', 'First aid']),
  ('riverside-family-resort', 'A bright modern resort with large family rooms, a pool and a play area. Buffet meals, lots of space for kids and easy-going staff.',
   array['Buffet meals', 'Veg & non-veg food', 'TV', 'Air conditioning', 'Hot water', 'Towels & toiletries', 'Lawn', 'Indoor games', 'Laundry', '24-hour reception', 'CCTV', 'Doctor on call', 'Power backup']),
  ('green-trail-hostel', 'A colourful backpacker hostel in town with dorm beds and a few private rooms. Shared kitchen, bike hire and a common room full of travellers swapping tips.',
   array['Hot water', 'Lockers', 'Common room', 'Laundry', 'Towels on request', 'CCTV', 'Power backup'])
) as d(slug, about, extra)
where h.slug = d.slug;

-- Everyday comforts most stays have, plus the extras the bigger resorts and town stays add.
update public.hotels set amenities = amenities || array[
  'Wardrobe', 'Bottled drinking water', 'Charging points', 'Reading lights', 'Daily housekeeping',
  'Smoke-free rooms', 'Fire extinguisher', 'Luggage storage', 'UPI & card payments'];
update public.hotels set amenities = amenities || array[
  'TV with DTH channels', 'Fridge', 'Electric kettle', 'Hair dryer', 'Iron on request', 'Intercom', 'Doctor on call']
where slug in ('hornbill-river-resort', 'backwater-bluff-resort', 'riverside-family-resort', 'dandeli-town-inn', 'teak-grove-villas');
update public.hotels set amenities = amenities || array['Electric kettle', 'Mini fridge']
where slug in ('riverbend-cottages', 'kingfisher-bend-retreat', 'syntheri-rock-cottages', 'kali-kayak-club');
update public.hotels set amenities = amenities || array['Shared fridge', 'Clothes line']
where slug in ('pepper-trail-homestay', 'areca-homestay', 'green-trail-hostel');
update public.hotels set amenities = amenities || array['Torch / lantern', 'Solar lighting']
where slug in ('kali-jungle-camp', 'bamboo-canopy-camp', 'hornbill-nest-treehouses', 'supa-backwater-camp');

-- Room details (made up for the demo): bed, size, bathroom, written "a · b · c" so the page shows them with icons.
update public.room_types set description = case
  when name ilike '%tent%' then '1 double bed · 140 sq ft · Attached washroom'
  when name ilike '%dorm%' then 'Bunk beds · Shared washrooms · Lockers'
  when name ilike '%treehouse%' then '1 queen bed · 160 sq ft · Private balcony · Attached bathroom'
  when name ilike '%family%' then '2 double beds · 320 sq ft · Attached bathroom'
  when name ilike '%cottage%' or name ilike '%hut%' then '1 queen bed · 260 sq ft · Attached bathroom · Sit-out'
  when name ilike '%suite%' or name ilike '%villa%' or name ilike '%premium%' or name ilike '%pool-view%' then '1 king bed · 380 sq ft · Attached bathroom · Balcony'
  when name ilike '%ac room%' or name ilike '%private room%' then '1 double bed · 180 sq ft · AC · Attached bathroom'
  else '1 king bed · 240 sq ft · Attached bathroom' end
where description is null;

-- Placeholder photos (Unsplash, free licence; see public/photos/CREDITS.md) until real photos arrive.
-- Rooms: one photo per kind of room, picked from the room name.
update public.room_types
set photos = jsonb_build_array(jsonb_build_object('alt', name, 'url', '/photos/rooms/' || case
  when name ilike '%tent%' then 'tent'
  when name ilike '%dorm%' then 'dorm'
  when name ilike '%treehouse%' then 'treehouse'
  when name ilike '%cottage%' or name ilike '%hut%' then 'cottage'
  when name ilike '%suite%' or name ilike '%villa%' or name ilike '%premium%' or name ilike '%pool-view%' then 'suite'
  when name ilike '%ac room%' or name ilike '%private room%' then 'town-room'
  else 'room' end || '.jpg'));

-- Resorts: cover photo, then each of its room photos, then campfire / food / evening shots, so the gallery swipes.
update public.hotels h
set photos = jsonb_build_array(jsonb_build_object('url', '/photos/stays/' || h.slug || '.jpg', 'alt', h.name))
  || coalesce((select jsonb_agg(p) from (select distinct r.photos -> 0 as p from public.room_types r where r.hotel_id = h.id) x), '[]'::jsonb)
  || jsonb_build_array(
       jsonb_build_object('url', '/photos/extra/campfire.jpg', 'alt', 'Campfire evening'),
       jsonb_build_object('url', '/photos/extra/food.jpg', 'alt', 'Home-style meals'),
       jsonb_build_object('url', '/photos/extra/evening.jpg', 'alt', 'Evening by the lawn'));

-- A wedding has taken the whole of Hornbill for three nights: shows "Sold out on these dates" in search.
insert into public.blocks (client_op_id, hotel_id, room_type_id, kind, from_date, to_date, rooms, note)
values ('55555555-5555-4555-8555-000000000004', '11111111-1111-4111-8111-000000000004', null, 'closure',
        '2026-11-27', '2026-11-30', null, 'Whole resort booked for a wedding');
