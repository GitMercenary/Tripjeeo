export const metadata = { title: 'Cancellation policy' };

// Draft wording from the mockup (admin → Settings). Sadik confirms the final rule (task #4).
export default function CancellationPolicy() {
  return (
    <div className="card">
      <h1>Cancellation policy</h1>
      <ul>
        <li>7 days or more before check-in: full refund.</li>
        <li>2 to 6 days before check-in: 50% refund.</li>
        <li>Less than 48 hours before check-in, or no-show: no refund.</li>
      </ul>
      <p>Some stays have their own rule; it is shown on the stay page before you pay.</p>
      <p>To cancel, open the booking link we sent you on WhatsApp, or message us. Cancellations and refunds are handled by our team, not the hotel. Refunds reach your account in 5–7 working days.</p>
    </div>
  );
}
