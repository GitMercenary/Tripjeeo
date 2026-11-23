// Browser forms → our API. Throws Error(<error code>) when the server says no, so each form maps the code to
// its own message.
export async function postJson<T = unknown>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const r = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(r.error ?? 'failed');
  return r;
}
