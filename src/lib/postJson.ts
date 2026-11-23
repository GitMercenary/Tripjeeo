// Browser forms → our API. Throws Error(<error code>) when the server says no, so each form maps the code to
// its own message.
// No connection (or the reply never arrived) → Error('offline'), so forms can say so in plain words.
export async function postJson<T = unknown>(url: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error('offline');
  }
  const r = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(r.error ?? 'failed');
  return r;
}
