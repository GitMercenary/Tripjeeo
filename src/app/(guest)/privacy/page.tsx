import Link from 'next/link';
import { brand } from '@/config/brand';

export const metadata = { title: 'Privacy policy' };

// DRAFT for review: plain-words starting point, aimed at India's DPDP Act 2023. Sadik (and ideally a lawyer) must check
// it before launch and add the company's legal name and a grievance contact. Not legal advice.
export default function Privacy() {
  const who = brand.legalName || brand.name;
  return (
    <div className="card legal">
      <h1>Privacy policy</h1>
      <p className="mute small">Last updated: November 2026</p>
      <p>This policy explains what personal data {who} (“{brand.name}”, “we”) collects when you use this website, why, and what you can do about it.</p>

      <h2>What we collect</h2>
      <ul>
        <li><strong>Booking details:</strong> the main guest’s name, phone number, email (if given), number of adults and children, dates and the stay you book.</li>
        <li><strong>Payment status:</strong> whether a payment succeeded, its amount and reference. Card, UPI and bank details are handled by Razorpay; we never see or store them.</li>
        <li><strong>Your wishlist:</strong> stays you save are kept in a cookie on your own device.</li>
        <li><strong>Basic technical data:</strong> like any website, our servers log things such as the pages requested and your browser type, to keep the site running and safe.</li>
      </ul>

      <h2>Why we use it</h2>
      <ul>
        <li>To make and manage your booking, and send your confirmation and updates on WhatsApp.</li>
        <li>To process payments and refunds.</li>
        <li>To answer your questions and handle cancellations.</li>
        <li>To meet legal and tax requirements.</li>
      </ul>
      <p>We do not sell your data, and we do not send you marketing messages without your permission.</p>

      <h2>Who we share it with</h2>
      <ul>
        <li><strong>The resort you book</strong>, so they can host you (name, phone, guests and dates).</li>
        <li><strong>Razorpay</strong>, to take payments and refunds.</li>
        <li><strong>WhatsApp (Meta)</strong>, to send booking messages to your number.</li>
        <li><strong>Our hosting and database providers</strong>, who store the data for us.</li>
        <li>Government authorities, only when the law requires it.</li>
      </ul>

      <h2>How long we keep it</h2>
      <p>We keep booking records as long as needed for the booking and for accounting and tax law (usually up to 8 years), then delete them.</p>

      <h2>Your rights</h2>
      <p>You can ask to see, correct or delete your personal data, or withdraw your consent, by <Link href="/contact">contacting us</Link>. We reply within 30 days. Some records must be kept for legal reasons even after you ask.</p>

      <h2>Children</h2>
      <p>Bookings must be made by an adult (18 or older). For children we only record how many are in a booking.</p>

      <h2>Changes</h2>
      <p>We may update this policy and will show the new date at the top of this page.</p>
    </div>
  );
}
