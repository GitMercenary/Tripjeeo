export const metadata = { title: 'Cancellation policy' };

// Draft wording (admin → Settings). Sadik confirms the final rule (task #4).
// Each resort's own rule (shown on its stay page, checkout and booking) wins; this is the fallback.
export default function CancellationPolicy() {
  return (
    <div className="card">
      <h1>Cancellation policy</h1>
      <p><strong>Each stay has its own cancellation rule.</strong> You see it on the stay page and at checkout before you pay, and again on your booking. That rule is the one that applies to your booking.</p>
      <p>If a stay does not show its own rule, this one applies:</p>
      <ul>
        <li>7 days or more before check-in: full refund.</li>
        <li>2 to 6 days before check-in: 50% refund.</li>
        <li>Less than 48 hours before check-in, or no-show: no refund.</li>
      </ul>
      <h2>How to cancel</h2>
      <p>Open the booking link we sent you on WhatsApp and tap <strong>Request a cancellation</strong>. Our team checks the refund under the stay’s rule and replies on WhatsApp. Cancellations and refunds are handled by our team, not the resort. Refunds reach your account in 5–7 working days.</p>
    </div>
  );
}
