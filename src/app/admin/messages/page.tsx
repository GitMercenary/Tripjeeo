import Link from 'next/link';
import { redirect } from 'next/navigation';
import { isOwner } from '@/lib/adminAuth';
import { listMessages, type MessageRow } from '@/lib/msgbox';
import { dbMode } from '@/lib/db';
import { paymentsMode } from '@/lib/payments';
import { formatPhone } from '@/lib/validate';

export const metadata = { title: 'Messages' };
export const dynamic = 'force-dynamic';

const WHO: Record<string, string> = {
  booking_confirmed_guest: 'To the guest',
  booking_new_reception: 'To the hotel',
  booking_new_owner: 'To the owner',
  needs_attention_owner: 'To the owner',
  car_request_owner: 'To the owner',
  bike_request_owner: 'To the owner',
  cancel_request_owner: 'To the owner',
  cancel_received_guest: 'To the guest',
  booking_cancelled_guest: 'To the guest',
  booking_receipt: 'Email receipt',
};

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

export default async function Messages() {
  if (!(await isOwner())) redirect('/admin/login?why=no-access');
  const rows = await listMessages();
  const demo = paymentsMode() !== 'razorpay' || dbMode() === 'local';
  const wa = rows.filter((r) => r.channel === 'whatsapp');
  const mail = rows.filter((r) => r.channel === 'email');

  return (
    <>
      <p className="small"><Link href="/admin">← Overview</Link></p>
      <h1>Messages</h1>
      <p className="mute">
        Every WhatsApp message and email the booking system sends.{' '}
        {demo && <strong>Demo mode: nothing is really sent, this shows what guests and staff would receive.</strong>}
      </p>
      {!rows.length && <div className="card">No messages yet. Make a test booking and pay, and they show up here.</div>}

      <div className="msg-cols">
        <section>
          <h2>WhatsApp</h2>
          <div className="phone" aria-label="WhatsApp messages">
            {wa.length === 0 && <p className="phone-empty">Nothing yet</p>}
            {wa.map((m) => <Bubble key={m.id} m={m} />)}
          </div>
        </section>
        <section>
          <h2>Email</h2>
          {mail.length === 0 && <div className="card mute">Nothing yet. Emails are sent when the guest gives an email address.</div>}
          {mail.map((m) => (
            <div className="mail card" key={m.id}>
              <div className="mail-meta small mute">To: {m.to_addr} · {time(m.at)}{m.booking_code && <> · {m.booking_code}</>}</div>
              <div className="mail-subj"><strong>{m.subject}</strong></div>
              <iframe title={m.subject ?? 'Email'} sandbox="" srcDoc={m.html ?? ''} className="mail-frame" />
            </div>
          ))}
        </section>
      </div>
    </>
  );
}

function Bubble({ m }: { m: MessageRow }) {
  return (
    <div className="wa-item">
      <div className="wa-to small">{WHO[m.template] ?? m.template} · {formatPhone(m.to_addr)}</div>
      <div className="wa-bubble">
        {m.body.split('\n').map((l, i) => <p key={i}>{l || ' '}</p>)}
        <span className="wa-time">{time(m.at)} ✓✓</span>
      </div>
    </div>
  );
}
