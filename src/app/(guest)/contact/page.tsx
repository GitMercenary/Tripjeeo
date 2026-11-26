import Link from 'next/link';
import { brand } from '@/config/brand';

export const metadata = { title: 'Contact us' };

// DRAFT: Sadik to confirm. The WhatsApp number and email come from src/config/brand.ts; empty ones stay hidden.
const wa = (text: string) => `https://wa.me/${brand.whatsappNumber}?text=${encodeURIComponent(text)}`;

export default function Contact() {
  const any = brand.whatsappNumber || brand.email;
  return (
    <div className="card legal">
      <h1>Contact us</h1>
      <p>We are a small team in {brand.region}. Write to us about a booking, a stay or anything else, and we reply as soon as we can, usually the same day.</p>
      {any ? (
        <ul>
          {brand.whatsappNumber && <li><strong>WhatsApp:</strong> <a href={wa(`Hi ${brand.name}, I have a question.`)}>+{brand.whatsappNumber}</a> (fastest)</li>}
          {brand.email && <li><strong>Email:</strong> <a href={`mailto:${brand.email}`}>{brand.email}</a></li>}
        </ul>
      ) : (
        <p>Our WhatsApp number and email are being set up. If you have a booking, reply to the WhatsApp message we sent you.</p>
      )}
      <p><strong>Already booked?</strong> Open the booking link we sent you on WhatsApp. It shows your booking, receipt and the option to request a cancellation.</p>

      <h2 id="how">How booking works</h2>
      <ol>
        <li><strong>Search.</strong> Pick a place, your dates and guests, or browse all stays.</li>
        <li><strong>Choose your stay and rooms.</strong> Prices are for your whole stay; taxes are shown before you pay.</li>
        <li><strong>Pay securely online</strong> through Razorpay (UPI, cards, net banking).</li>
        <li><strong>Get confirmation on WhatsApp</strong> with your booking details and the resort’s location.</li>
      </ol>
      <p>Plans changed? See the <Link href="/cancellation-policy">cancellation policy</Link>.</p>

      <h2 id="owners">Own a resort in Dandeli?</h2>
      <p>List it on {brand.name} and get bookings from guests across India. We handle the online booking and payment; you host the guests.</p>
      {brand.whatsappNumber ? (
        <p><a className="btn" href={wa(`Hi, I own a resort in Dandeli and would like to list it on ${brand.name}.`)}>Message us on WhatsApp</a></p>
      ) : brand.email ? (
        <p>Email us at <a href={`mailto:${brand.email}?subject=${encodeURIComponent('List my resort')}`}>{brand.email}</a> with your resort’s name and place.</p>
      ) : (
        <p>Our contact details are being set up. Please check back soon.</p>
      )}
    </div>
  );
}
