import Link from 'next/link';
import { brand } from '@/config/brand';

export const metadata = { title: 'Terms & conditions' };

// DRAFT for review: written in plain words as a starting point. Sadik (and ideally a lawyer) must check it before launch,
// and fill in the company's legal name and address. Not legal advice.
export default function Terms() {
  const who = brand.legalName || brand.name;
  return (
    <div className="card legal">
      <h1>Terms &amp; conditions</h1>
      <p className="mute small">Last updated: November 2026</p>
      <p>These terms apply when you use the {brand.name} website and book a stay through it. By booking, you agree to them.</p>

      <h2>1. What {brand.name} does</h2>
      <p>{brand.name} (run by {who}) is an online platform for booking stays at resorts, cottages, camps and homestays in and around {brand.region}. The stay itself is provided by the resort (the “host”). We take the booking and the payment on the host’s behalf and send you the confirmation.</p>

      <h2>2. Booking</h2>
      <ul>
        <li>A booking is confirmed only after full payment and the confirmation we send you on WhatsApp.</li>
        <li>Please give correct details: the name of the main guest, a working phone number and the right number of adults and children.</li>
        <li>The main guest must be 18 or older. Children must be above 5 years of age.</li>
        <li>Room photos and descriptions come from the host. We check every stay, but small differences can happen.</li>
      </ul>

      <h2>3. Prices and payment</h2>
      <ul>
        <li>Prices are in Indian rupees (₹). Taxes and any extra charges are shown before you pay.</li>
        <li>Payments are processed securely by Razorpay. We do not see or store your card or bank details.</li>
        <li>If a payment fails or is charged twice, the extra amount is returned to your account by your bank or Razorpay.</li>
      </ul>

      <h2>4. Cancellations and refunds</h2>
      <p>Each stay has its own cancellation rule, shown on the stay page and at checkout. Refunds follow that rule. See the full <Link href="/cancellation-policy">cancellation and refund policy</Link>. If a host has to cancel your booking, you get a full refund.</p>

      <h2>5. At the stay</h2>
      <ul>
        <li>Carry a valid photo ID for every adult guest (Aadhaar, passport, driving licence or voter ID). Hosts may refuse check-in without it.</li>
        <li>Check-in and check-out times and house rules are set by the host and shown on the stay page.</li>
        <li>Guests are responsible for any damage they cause to the property.</li>
        <li>River, jungle and adventure activities carry risk. Follow the safety instructions of the host and guides. Activities booked directly with the host or another company are between you and them.</li>
      </ul>

      <h2>6. Our responsibility</h2>
      <p>We work hard to list only reliable stays, but the host is responsible for the stay, its services and its safety. To the extent the law allows, our liability for a booking is limited to the amount you paid us for it.</p>

      <h2>7. Changes to these terms</h2>
      <p>We may update these terms. The version on this page when you book is the one that applies to your booking.</p>

      <h2>8. Contact and disputes</h2>
      <p>Questions or complaints: <Link href="/contact">contact us</Link>. These terms are governed by the laws of India, and the courts of Karnataka have jurisdiction.</p>
    </div>
  );
}
