import { ProxyAgent, fetch as undiciFetch } from 'undici';

const baseUrl = (process.env.WORKER_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
const proxy = process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.ALL_PROXY;
const dispatcher = proxy ? new ProxyAgent(proxy) : undefined;
const requestFetch = (url, init = {}) => undiciFetch(url, { ...init, ...(dispatcher ? { dispatcher } : {}) });

async function call(path, init = {}) {
  const response = await requestFetch(`${baseUrl}${path}`, { ...init, headers: { accept: 'application/json', ...(init.headers || {}) } });
  const text = await response.text();
  let body;
  try { body = JSON.parse(text); } catch { body = { text }; }
  if (!response.ok) throw new Error(`${init.method || 'GET'} ${path} -> ${response.status}: ${JSON.stringify(body)}`);
  return body;
}

const markets = await call('/v1/markets');
if (markets.source !== 'CoinGecko' || markets.status === 'unavailable') throw new Error('CoinGecko market observation unavailable');
const sol = markets.assets?.find((asset) => asset.id === 'solana');
if (!Number.isFinite(sol?.priceUsd) || sol.priceUsd <= 0) throw new Error('SOL market mark unavailable');

const startedAt = new Date().toISOString();
const requestedNotionalUsdE12 = '100000000000000';
const requestedInputRaw = Math.max(1, Math.floor(100 / sol.priceUsd * 1e9)).toString();
const deadlineAt = new Date(Date.now() + 120_000).toISOString();
const session = await call('/v1/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
const auth = { authorization: `Bearer ${session.token}`, 'content-type': 'application/json' };
const experiment = {
  action: 'start',
  experiment: {
    id: `smoke-forward-${Date.now()}`,
    inputMint: 'So11111111111111111111111111111111111111112',
    outputMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    inputDecimals: 9,
    outputDecimals: 6,
    requestedInputRaw,
    requestedNotionalUsdE12,
    startedAt,
    scheduledAt: startedAt,
    deadlineAt,
  },
};
const start = await call('/v1/experiments', { method: 'POST', headers: { ...auth, 'idempotency-key': `smoke-start-${Date.now()}` }, body: JSON.stringify(experiment) });
if (!start.authoritative || start.state?.observations?.length !== 1) throw new Error('forward start did not persist one authoritative observation');

// Jupiter observations are cached briefly to protect the zero-budget deployment.
// Waiting beyond that TTL proves the later observation is genuinely timestamped.
await new Promise((resolve) => setTimeout(resolve, 6_000));
const observe = await call('/v1/experiments', { method: 'POST', headers: { ...auth, 'idempotency-key': `smoke-observe-${Date.now()}` }, body: JSON.stringify({ action: 'observe', experimentId: start.id }) });
if (observe.state?.observations?.length !== 2) throw new Error('forward observe did not append a later observation');
if (new Set(observe.state.policies.map((policy) => policy.fillObservationSequence)).size < 2) throw new Error('forward policies did not retain independent fill observations');

const outcome = await call('/v1/experiments', { method: 'POST', headers: { ...auth, 'idempotency-key': `smoke-outcome-${Date.now()}` }, body: JSON.stringify({ action: 'outcome', experimentId: start.id }) });
if (outcome.state?.lifecycleStatus !== 'outcome-evaluated') throw new Error('forward outcome was not evaluated');
const replay = await call(`/v1/receipts/${encodeURIComponent(start.receiptId)}/replay`, { headers: { authorization: auth.authorization } });
if (!replay.matchesPolicyState || replay.integrityMatches !== true) throw new Error('authoritative receipt replay or integrity verification failed');

console.log(JSON.stringify({
  ok: true,
  worker: baseUrl,
  receiptId: start.receiptId,
  observations: outcome.state.observations.length,
  policyStatuses: outcome.state.policies.map((policy) => ({ id: policy.id, status: policy.status, completionPct: policy.completionPct, costStatus: policy.costStatus })),
  replayMatches: replay.matchesPolicyState,
  integrityMatches: replay.integrityMatches,
  marketSource: markets.source,
}, null, 2));
