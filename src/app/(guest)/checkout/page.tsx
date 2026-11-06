// Placeholder. Build phase: guest details form → POST /api/checkout (creates 10-min hold + Razorpay order)
// → Razorpay Checkout (loaded only on this page) → redirect to /booking/[code]. The webhook confirms, not the browser.
export const metadata = { title: 'Checkout' };

export default function Checkout() {
  return (
    <div className="card">
      <h1>Your details</h1>
      <p className="mute">Rooms are held for 10 minutes while you pay. No account needed; your booking link comes on WhatsApp.</p>
      <p className="mute">[Skeleton: form + Razorpay Checkout come in the build phase.]</p>
    </div>
  );
}
