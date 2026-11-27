// WhatsApp Cloud API: interface + stub. Real sends need approved message templates (Meta).
// Until WHATSAPP_* env vars exist, messages are logged, never sent.
import 'server-only';
import { env } from '@/lib/env';
import { templateValues } from '@/lib/waValues';

export type WhatsAppTemplate =
  | { name: 'booking_confirmed_guest'; to: string; params: { guestName: string; hotel: string; dates: string; code: string; amount: string; link: string; location: string } }
  | { name: 'booking_new_reception'; to: string; params: { hotel: string; rooms: string; dates: string; code: string } }
  | { name: 'booking_new_owner'; to: string; params: { hotel: string; amount: string; code: string; dates: string } }
  | { name: 'needs_attention_owner'; to: string; params: { what: string; code: string } }
  | { name: 'car_request_owner'; to: string; params: { code: string; seats: string; from: string; when: string } }
  | { name: 'bike_request_owner'; to: string; params: { code: string; bikes: string; days: string; pickup: string } }
  | { name: 'cancel_request_owner'; to: string; params: { code: string; reason: string } }
  | { name: 'cancel_received_guest'; to: string; params: { guestName: string; code: string; hotel: string; link: string } }
  | { name: 'booking_cancelled_guest'; to: string; params: { guestName: string; code: string; hotel: string; refund: string; link: string } };

export interface WhatsAppSender {
  send(msg: WhatsAppTemplate): Promise<{ ok: boolean; id?: string; error?: string }>;
}

class LogOnlySender implements WhatsAppSender {
  async send(msg: WhatsAppTemplate) {
    console.info('[whatsapp:dry-run]', msg.name, msg.to);
    return { ok: true, id: 'dry-run' };
  }
}

class CloudApiSender implements WhatsAppSender {
  private readonly phoneNumberId: string;
  private readonly token: string;

  constructor(phoneNumberId: string, token: string) {
    this.phoneNumberId = phoneNumberId;
    this.token = token;
  }

  async send(msg: WhatsAppTemplate) {
    // Values in the order of the approved templates (docs/SETUP-ACCOUNTS.md), never empty, cleaned for Meta.
    const res = await fetch(`https://graph.facebook.com/v21.0/${this.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: msg.to,
        type: 'template',
        template: {
          name: msg.name,
          language: { code: 'en' },
          components: [{ type: 'body', parameters: templateValues(msg).map((text) => ({ type: 'text', text })) }],
        },
      }),
      cache: 'no-store',
    });
    if (!res.ok) return { ok: false, error: `${res.status} ${await res.text()}` };
    const json = (await res.json()) as { messages?: { id: string }[] };
    return { ok: true, id: json.messages?.[0]?.id };
  }
}

export function whatsapp(): WhatsAppSender {
  const id = env('WHATSAPP_PHONE_NUMBER_ID');
  const token = env('WHATSAPP_ACCESS_TOKEN');
  return id && token ? new CloudApiSender(id, token) : new LogOnlySender();
}
