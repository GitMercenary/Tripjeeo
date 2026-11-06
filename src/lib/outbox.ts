'use client';
// Reception offline outbox (IndexedDB). Every desk action gets a client_op_id (uuid) the moment it is
// tapped, so replaying it any number of times creates it once (create_block / close_dates are
// idempotent on client_op_id). Replay design: docs/ARCHITECTURE.md §Offline outbox.

export type OutboxOp =
  | {
      kind: 'block';
      clientOpId: string;
      queuedAt: string;
      roomTypeId: string;
      from: string;
      to: string;
      rooms: number;
      guestName?: string;
      guestPhone?: string;
    }
  | { kind: 'close'; clientOpId: string; queuedAt: string; hotelId: string; roomTypeId: string | null; from: string; to: string; reason: string }
  | { kind: 'status'; clientOpId: string; queuedAt: string; bookingId: string; status: 'checked_in' | 'no_show' | 'completed' };

/** Distributive Omit so each union member keeps its own fields. */
type NewOp = OutboxOp extends infer T ? (T extends OutboxOp ? Omit<T, 'clientOpId' | 'queuedAt'> : never) : never;

const DB = 'reception-outbox';
const STORE = 'ops';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'clientOpId' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const r = fn(db.transaction(STORE, mode).objectStore(STORE));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export async function enqueue(op: NewOp): Promise<OutboxOp> {
  const full = { ...op, clientOpId: crypto.randomUUID(), queuedAt: new Date().toISOString() } as OutboxOp;
  await tx('readwrite', (s) => s.put(full));
  return full;
}

export const pending = () => tx<OutboxOp[]>('readonly', (s) => s.getAll() as IDBRequest<OutboxOp[]>);
const remove = (id: string) => tx('readwrite', (s) => s.delete(id));

export type ReplayResult = { sent: number; conflicts: string[]; failed: number; offline: boolean };

/**
 * Send queued ops oldest-first. 2xx → done (incl. conflict=true, which Sadik resolves).
 * 4xx → permanent (rejected by the rules) → dropped and reported. Network error / 5xx → stop, retry later.
 */
export async function replay(endpoint = '/api/reception/ops'): Promise<ReplayResult> {
  const ops = (await pending()).sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
  const out: ReplayResult = { sent: 0, conflicts: [], failed: 0, offline: false };
  for (const op of ops) {
    let res: Response;
    try {
      res = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(op) });
    } catch {
      out.offline = true;
      break;
    }
    if (res.ok) {
      const body = (await res.json().catch(() => ({}))) as { conflict?: boolean };
      if (body.conflict) out.conflicts.push(op.clientOpId);
      await remove(op.clientOpId);
      out.sent++;
    } else if (res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 408 && res.status !== 429) {
      await remove(op.clientOpId);
      out.failed++;
    } else {
      break; // 401 (re-login), 5xx, rate limit: keep everything, try again later
    }
  }
  return out;
}

/** Wire once on the reception screen: replay on load, when signal returns, and every 30 s. */
export function startOutbox(onResult: (r: ReplayResult) => void) {
  const run = () => replay().then(onResult).catch(() => undefined);
  run();
  window.addEventListener('online', run);
  const t = window.setInterval(run, 30_000);
  return () => {
    window.removeEventListener('online', run);
    window.clearInterval(t);
  };
}
