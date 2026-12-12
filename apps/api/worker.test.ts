import { describe, expect, it } from 'vitest';
import worker from './worker';

class MemoryD1 {
  sessions = new Map<string, { owner_key: string; expires_at: string; revoked_at?: string; auth_method: string }>();
  receipts = new Map<string, { id: string; owner_key: string; mode: string; payload: string; created_at: string; updated_at: string }>();
  idempotency = new Map<string, { request_digest?: string; response_status: number; response_payload: string }>();
  rates = new Map<string, number>();

  prepare(sql: string) {
    let values: unknown[] = [];
    const statement = {
      bind: (...args: unknown[]) => { values = args; return statement; },
      run: async () => {
        if (sql.includes('INSERT INTO workspace_sessions')) this.sessions.set(String(values[0]), { owner_key: String(values[1]), expires_at: String(values[4]), auth_method: String(values[5]) });
        if (sql.includes('UPDATE workspace_sessions SET revoked_at')) { const row = this.sessions.get(String(values[1])); if (row) row.revoked_at = String(values[0]); return { meta: { changes: row ? 1 : 0 } }; }
        if (sql.includes('UPDATE workspace_sessions SET last_seen_at')) return { meta: { changes: 1 } };
        if (sql.includes('INSERT INTO rate_limits')) { const key = `${values[0]}:${values[1]}:${values[2]}`; this.rates.set(key, (this.rates.get(key) || 0) + 1); }
        if (sql.includes('INSERT OR IGNORE INTO receipts')) { const id = String(values[0]); if (!this.receipts.has(id)) this.receipts.set(id, { id, owner_key: String(values[1]), mode: String(values[2]), payload: String(values[3]), created_at: String(values[4]), updated_at: String(values[5]) }); }
        if (sql.includes('INSERT OR IGNORE INTO idempotency_keys')) this.idempotency.set(`${values[0]}:${values[1]}:${values[2]}`, { request_digest: values[3] ? String(values[3]) : undefined, response_status: Number(values[4]), response_payload: String(values[5]) });
        return { meta: { changes: 1 } };
      },
      all: async () => {
        if (sql.includes('SELECT owner_key, expires_at')) {
          const row = this.sessions.get(String(values[0]));
          return { results: row ? [row] : [] };
        }
        if (sql.includes('SELECT request_count')) return { results: [] };
        if (sql.includes('SELECT response_status')) { const row = this.idempotency.get(`${values[0]}:${values[1]}:${values[2]}`); return { results: row ? [row] : [] }; }
        if (sql.includes('SELECT id, mode, payload, created_at FROM receipts')) return { results: [...this.receipts.values()].filter((row) => row.owner_key === String(values[0])) };
        if (sql.includes('SELECT id, mode, payload, created_at, updated_at FROM receipts')) { const row = this.receipts.get(String(values[0])); return { results: row && row.owner_key === String(values[1]) ? [row] : [] }; }
        return { results: [] };
      },
    };
    return statement;
  }
}

describe('Worker security and persistence contract', () => {
  it('isolates workspace activity and makes paper writes idempotent', async () => {
    const db = new MemoryD1();
    const env = { DB: db as any, ENABLE_PAPER: 'true', ALLOWED_ORIGINS: 'https://keel-capital-decision-lab.vercel.app' } as any;
    const session = await worker.fetch(new Request('https://api.test/v1/session', { method: 'POST', body: '{}' }), env);
    expect(session.status).toBe(201);
    const token = (await session.json() as { token: string }).token;
    expect((await worker.fetch(new Request('https://api.test/v1/activity'), env)).status).toBe(401);
    const first = await worker.fetch(new Request('https://api.test/v1/experiments', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'idempotency-key': 'write-1', 'content-type': 'application/json' }, body: JSON.stringify({ id: 'paper-contract', payload: { mode: 'paper' } }) }), env);
    const second = await worker.fetch(new Request('https://api.test/v1/experiments', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'idempotency-key': 'write-1', 'content-type': 'application/json' }, body: JSON.stringify({ id: 'paper-contract', payload: { mode: 'paper' } }) }), env);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(await first.text()).toBe(await second.text());
    const mismatch = await worker.fetch(new Request('https://api.test/v1/experiments', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'idempotency-key': 'write-1', 'content-type': 'application/json' }, body: JSON.stringify({ id: 'paper-contract', payload: { mode: 'changed' } }) }), env);
    expect(mismatch.status).toBe(409);
    const secondSession = await worker.fetch(new Request('https://api.test/v1/session', { method: 'POST', body: '{}' }), env);
    const secondToken = (await secondSession.json() as { token: string }).token;
    const activity = await worker.fetch(new Request('https://api.test/v1/activity', { headers: { authorization: `Bearer ${secondToken}` } }), env);
    expect((await activity.json() as { entries: unknown[] }).entries).toHaveLength(0);
  });
});
