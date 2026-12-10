import { fetch, ProxyAgent, setGlobalDispatcher } from 'undici';

const base = process.env.WORKER_URL;
if (!base) { console.log('Worker smoke skipped: set WORKER_URL to a deployed Worker URL.'); process.exit(0); }
const proxy = process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.ALL_PROXY;
if (proxy) setGlobalDispatcher(new ProxyAgent(proxy));

for (const path of ['/v1/health', '/v1/markets', '/v1/quotes?amount=10000000']) {
  const response = await fetch(`${base.replace(/\/$/, '')}${path}`);
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  const body = await response.json();
  if (path.includes('/markets') && body.source !== 'CoinGecko') throw new Error('Worker market source is not CoinGecko');
  if (path.includes('/quotes') && body.validity !== 'bounded quote; not a fill') throw new Error('Worker quote lost bounded semantics');
  console.log(`WORKER PASS ${path}`);
}

if (process.env.WORKER_SMOKE_WRITE === 'true') {
  const session = await fetch(`${base.replace(/\/$/, '')}/v1/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'smoke-paper-workspace' }) });
  if (session.status !== 201) throw new Error(`/v1/session returned ${session.status}`);
  const sessionBody = await session.json();
  const response = await fetch(`${base.replace(/\/$/, '')}/v1/experiments`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${sessionBody.token}` },
    body: JSON.stringify({ id: `smoke-${Date.now()}`, payload: JSON.stringify({ mode: 'paper', source: 'smoke-worker' }) }),
  });
  if (response.status !== 201) throw new Error(`/v1/experiments returned ${response.status}`);
  console.log('WORKER PASS /v1/experiments (D1 write)');
}
