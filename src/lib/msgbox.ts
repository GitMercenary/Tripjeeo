import 'server-only';
import { rpc } from '@/lib/db';
import { whatsapp, type WhatsAppTemplate } from '@/lib/whatsapp';
import { waText } from '@/lib/messages';

// The message log (table `outbox`). Not to be confused with lib/outbox.ts, the reception desk's offline queue.
export type MessageRow = {
  id: string; at: string; channel: 'whatsapp' | 'email'; to_addr: string; template: string;
  subject: string | null; body: string; html: string | null; booking_code: string | null; status: 'saved' | 'sent' | 'failed';
};

/** Sends through WhatsApp when keys exist (status sent/failed), otherwise only saves it (status saved = demo). */
export async function sendWhatsApp(msg: WhatsAppTemplate, code: string | null) {
  const r = await whatsapp().send(msg).catch((e: unknown) => ({ ok: false, id: undefined, error: String(e) }));
  const status = !r.ok ? 'failed' : r.id === 'dry-run' ? 'saved' : 'sent';
  await rpc('outbox_add', { p_channel: 'whatsapp', p_to: msg.to, p_template: msg.name, p_subject: null, p_body: waText(msg), p_html: null, p_code: code, p_status: status });
  return r;
}

/** No email provider yet: the email is saved for the demo inbox. A real sender plugs in here. */
export async function sendEmail(e: { to: string; template: string; subject: string; text: string; html: string; code: string }) {
  await rpc('outbox_add', { p_channel: 'email', p_to: e.to, p_template: e.template, p_subject: e.subject, p_body: e.text, p_html: e.html, p_code: e.code, p_status: 'saved' });
}

export async function listMessages(limit = 60): Promise<MessageRow[]> {
  const r = await rpc<MessageRow[]>('outbox_list', { p_limit: limit });
  return r.data ?? [];
}
