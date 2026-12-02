// Content for the four home-page sections below "All stays": Luxury & Premium, Activities, Why choose us, Reviews.
// Edit the words, prices and photos here; the page reads everything from this file. Photos live in public/photos/home/
// (stock from Unsplash, free licence; see public/photos/CREDITS.md). Replace them with real Tripjeeo photos when available.

/** Luxury & Premium cards. A card's button lists the stays whose price per night is in its range (rupees; no max = no limit).
 *  The ranges suit the demo data (₹600 to ₹5,600 a night); set them to the real price levels before launch. */
export const tiers = [
  {
    key: 'luxury',
    title: 'Luxury stays',
    line: 'Private pool villas and suites by the Kali, with the finest views, food and service.',
    minPrice: 4500,
    maxPrice: null as number | null,
    chips: [{ icon: 'pool', label: 'Private pool' }, { icon: 'river', label: 'River view' }, { icon: 'meals', label: 'All meals' }],
    button: 'See luxury stays',
    photos: [
      { src: '/photos/home/lux-1.jpg', alt: 'Villa with a private pool at dusk' },
      { src: '/photos/home/lux-2.jpg', alt: 'Pool villa from above, among palm trees' },
      { src: '/photos/home/lux-3.jpg', alt: 'Private plunge pool beside a villa' },
    ],
  },
  {
    key: 'premium',
    title: 'Premium stays',
    line: 'Comfortable resorts and glamping with a pool, good meals and the jungle at your door.',
    minPrice: 3000,
    maxPrice: 4499 as number | null,
    chips: [{ icon: 'pool', label: 'Pool' }, { icon: 'breakfast', label: 'Breakfast included' }, { icon: 'jungle', label: 'Jungle views' }],
    button: 'See premium stays',
    photos: [
      { src: '/photos/home/pre-1.jpg', alt: 'Resort building beside a blue pool' },
      { src: '/photos/home/pre-2.jpg', alt: 'Pool and cottage at a resort' },
      { src: '/photos/home/pre-3.jpg', alt: 'Large glamping tent in the forest' },
    ],
  },
] as const;

/** Things to do in Dandeli. */
export const activities = [
  { name: 'White-water rafting', tag: 'Adventure', icon: 'peak', line: 'Ride the Kali’s rapids with a trained guide. Best from October to May.', photo: '/photos/home/act-rafting.jpg' },
  { name: 'Kayaking', tag: 'River', icon: 'waves', line: 'Paddle the calm backwaters at your own pace, morning or evening.', photo: '/photos/home/act-kayaking.jpg' },
  { name: 'Jungle jeep safari', tag: 'Wildlife', icon: 'paw', line: 'Drive through the Dandeli forest looking for deer, bison and, if you’re lucky, a black panther.', photo: '/photos/home/act-safari.jpg' },
  { name: 'Bird watching', tag: 'Wildlife', icon: 'paw', line: 'Spot great hornbills, kingfishers and over 200 kinds of birds at dawn.', photo: '/photos/home/act-birding.jpg' },
  { name: 'Coracle ride', tag: 'River', icon: 'waves', line: 'Float down the river in a round bamboo boat, a Dandeli favourite.', photo: '/photos/home/act-coracle.jpg' },
  { name: 'Zip-line', tag: 'Adventure', icon: 'peak', line: 'Fly over the treetops and the river on a safe, guided zip-line.', photo: '/photos/home/act-zipline.jpg' },
  { name: 'Waterfalls & Syntheri Rocks', tag: 'Nature', icon: 'falls', line: 'Visit Sathodi Falls and the giant Syntheri Rocks on a half-day trip.', photo: '/photos/home/act-waterfall.jpg' },
];

/** Why choose us: four reasons, each with an animated icon (see WhyUs.tsx for the icons). */
export const reasons = [
  { icon: 'shield', title: 'Verified stays', line: 'Our team visits and checks every stay before it is listed.' },
  { icon: 'tag', title: 'Best prices', line: 'Book direct with no hidden fees. Taxes shown before you pay.' },
  { icon: 'chat', title: 'Confirmed on WhatsApp', line: 'Your booking details reach your phone right after you pay.' },
  { icon: 'lock', title: 'Secure payment', line: 'Pay safely by UPI, card or net banking through Razorpay.' },
] as const;

/** Guest reviews.
 *  TODO before launch: these are SAMPLE reviews written for the design. Replace them with real guest reviews (with the
 *  guests' permission). Showing made-up reviews as real on the live site misleads guests and breaks consumer rules. */
export const reviews = [
  { name: 'Priya S.', from: 'Bengaluru', stay: 'Riverbend Cottages', stars: 5, text: 'The cottage was right on the river and the staff were so kind. Rafting was the best part of our trip.' },
  { name: 'Rahul M.', from: 'Pune', stay: 'Supa Backwater Camp', stars: 5, text: 'Booking took a minute and the confirmation came on WhatsApp straight away. The food at the camp was excellent.' },
  { name: 'Ananya K.', from: 'Hubballi', stay: 'Bamboo Canopy Camp', stars: 4, text: 'Peaceful place in the jungle. We saw hornbills from our tent in the morning. Will come back with friends.' },
  { name: 'Vikram R.', from: 'Mumbai', stay: 'Hornbill River Resort', stars: 5, text: 'Clean rooms, a lovely pool and a great view of the Kali. Everything was just as shown on the site.' },
  { name: 'Sneha P.', from: 'Goa', stay: 'Kali Jungle Camp', stars: 5, text: 'Perfect weekend away. The team helped us plan the safari and the coracle ride. Highly recommend.' },
  { name: 'Arjun D.', from: 'Belagavi', stay: 'Dandeli Town Inn', stars: 4, text: 'Good value stay close to town. Simple, clean and the owner was very helpful with directions.' },
];
