import { appendForwardObservation, buildExecutionCapacityCurve, createForwardExperiment, decimalToScaled, evaluateDecision, recordForwardOutcome, replayForwardExperiment, type ForwardExperimentState, type ForwardObservation } from '../../packages/engine/src/index';

interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  run(): Promise<unknown>;
  all(): Promise<{ results?: unknown[] }>;
}

interface D1Database {
  prepare(query: string): D1Statement;
  batch?(statements: D1Statement[]): Promise<unknown[]>;
}

interface Env {
  DB?: D1Database;
  COINGECKO_API_KEY?: string;
  COINGECKO_PRO_API_KEY?: string;
  JUPITER_API_KEY?: string;
  HELIUS_API_KEY?: string;
  PRIVY_APP_ID?: string;
  PRIVY_APP_SECRET?: string;
  ALLOWED_ORIGINS?: string;
  COINGECKO_BASE_URL?: string;
  COINGECKO_ONCHAIN_BASE_URL?: string;
  JUPITER_SWAP_BASE_URL?: string;
  ENABLE_PAPER?: string;
  ENABLE_LIVE_SPOT?: string;
  ENABLE_LIVE_LP?: string;
  ENABLE_LIVE_PERPS?: string;
  KEEL_ABLATION?: string;
}

const json = (body: unknown, status = 200, origin = '*') => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type, authorization, idempotency-key', 'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS' } });
const safeError = (error: unknown) => String(error).slice(0, 180);

function corsOrigin(request: Request, env: Env) {
  const requestOrigin = request.headers.get('origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((x) => x.trim()).filter(Boolean);
  return allowed.includes(requestOrigin) ? requestOrigin : (allowed[0] || '*');
}

type CacheEntry = { expiresAt: number; value: unknown };
const providerCache = new Map<string, CacheEntry>();

async function cachedProvider<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const cached = providerCache.get(key);
  if (cached && cached.expiresAt > now) return cached.value as T;
  // Do not retain unresolved promises in Worker module scope. A promise created
  // by one request can outlive that request and Cloudflare will reject a later
  // request that tries to await it. The bounded value cache is safe to reuse;
  // request-local callers already share their own Promise.all work.
  const value = await load();
  providerCache.set(key, { expiresAt: Date.now() + ttlMs, value });
  return value;
}

async function fetchCoinGeckoUncached(env: Env) {
  if (env.KEEL_ABLATION === 'coingecko') throw new Error('CoinGecko dependency ablated');
  const base = env.COINGECKO_BASE_URL || 'https://pro-api.coingecko.com/api/v3';
  const onchain = env.COINGECKO_ONCHAIN_BASE_URL || (env.COINGECKO_PRO_API_KEY || env.COINGECKO_API_KEY ? 'https://pro-api.coingecko.com/api/v3/onchain' : 'https://api.geckoterminal.com/api/v2');
  const key = env.COINGECKO_API_KEY || env.COINGECKO_PRO_API_KEY;
  const headers: Record<string, string> = { accept: 'application/json', 'user-agent': 'KEEL-Worker/0.1' };
  if (key) headers['x-cg-pro-api-key'] = key;
  const [response, poolsResponse] = await Promise.all([fetch(`${base}/simple/price?ids=solana,usd-coin,bonk,raydium,orca,jupiter-exchange-solana&vs_currencies=usd&include_24hr_change=true`, { headers }), fetch(`${onchain}/networks/solana/pools?page=1`, { headers })]);
  const body = await response.json() as Record<string, { usd?: number; usd_24h_change?: number }>;
  const poolsBody = await poolsResponse.json() as { data?: Array<{ id?: string; attributes?: Record<string, any> }> };
  if (!response.ok || !poolsResponse.ok) throw new Error(`CoinGecko ${response.status}/${poolsResponse.status}`);
  const names: Record<string, [string, string]> = { solana: ['SOL', 'Solana'], 'usd-coin': ['USDC', 'USD Coin'], bonk: ['BONK', 'Bonk'], raydium: ['RAY', 'Raydium'] };
  const normalisePool = (row: { id?: string; attributes?: Record<string, any> }) => { const a = row.attributes || {}; const parts = String(a.name || '').split('/').map((x) => x.trim()); return { id: row.id || a.address || '', address: a.address || String(row.id || '').split('_').slice(1).join('_'), name: a.name || a.pool_name || 'Unknown pool', baseSymbol: a.base_token_symbol || parts[0] || null, quoteSymbol: a.quote_token_symbol || parts[1] || null, baseMint: a.base_token_address || a.base_token_id || null, quoteMint: a.quote_token_address || a.quote_token_id || null, basePriceUsd: Number.isFinite(Number(a.base_token_price_usd)) ? Number(a.base_token_price_usd) : null, quotePriceUsd: Number.isFinite(Number(a.quote_token_price_usd)) ? Number(a.quote_token_price_usd) : null, reserveUsd: Number.isFinite(Number(a.reserve_in_usd)) ? Number(a.reserve_in_usd) : null, volumeUsd24h: Number.isFinite(Number(a.volume_usd?.h24)) ? Number(a.volume_usd.h24) : null, feePercent: Number.isFinite(Number(a.pool_fee_percentage)) ? Number(a.pool_fee_percentage) : null, priceChange24h: Number.isFinite(Number(a.price_change_percentage?.h24)) ? Number(a.price_change_percentage.h24) : null, transactions24h: a.transactions?.h24 || null, createdAt: a.pool_created_at || null, source: 'CoinGecko Onchain / GeckoTerminal' }; };
  const pools = (poolsBody.data || []).map(normalisePool).filter((pool) => pool.address);
  const mintKeyedEntries = await Promise.all(['So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'].map(async (mint) => {
    try { const response = await fetch(`${onchain}/networks/solana/tokens/${mint}/pools?page=1`, { headers }); const body = await response.json() as { data?: Array<{ id?: string; attributes?: Record<string, any> }> }; return [mint, response.ok ? (body.data || []).map(normalisePool).filter((pool) => pool.address).slice(0, 8) : []] as const; } catch { return [mint, []] as const; }
  }));
  const mintKeyedPools = Object.fromEntries(mintKeyedEntries);
  const stable = pools.filter((pool) => pool.reserveUsd !== null && /SOL\s*\/\s*USDC|USDC\s*\/\s*SOL/i.test(pool.name));
  const selectedPool = [...(stable.length ? stable : pools)].sort((a, b) => (b.volumeUsd24h || 0) - (a.volumeUsd24h || 0))[0] || null;
  let selectedPoolOhlcv: unknown[] = []; let selectedPoolActivity: unknown = null;
  if (selectedPool) {
    const [ohlcvResponse, tradesResponse, eventsResponse] = await Promise.all([fetch(`${onchain}/networks/solana/pools/${selectedPool.address}/ohlcv/day?aggregate=1&limit=90`, { headers }), fetch(`${onchain}/networks/solana/pools/${selectedPool.address}/trades`, { headers }), fetch(`${onchain}/networks/solana/pools/${selectedPool.address}/liquidity_events`, { headers })]);
    const ohlcvBody = await ohlcvResponse.json() as { data?: { attributes?: { ohlcv_list?: unknown[] } } };
    const tradesBody = await tradesResponse.json() as { data?: unknown[] };
    const eventsBody = await eventsResponse.json() as { data?: unknown[] };
    selectedPoolOhlcv = ohlcvBody.data?.attributes?.ohlcv_list || [];
    selectedPoolActivity = { tradeCount: tradesBody.data?.length || 0, liquidityEventCount: eventsBody.data?.length || 0, availability: { trades: tradesResponse.ok, liquidityEvents: eventsResponse.ok } };
  }
  const analyst = await Promise.allSettled([
    fetch(`${onchain}/networks/solana/pools/megafilter?page=1&min_liquidity_usd=1000&min_volume_usd_24h=100`, { headers }).then(async (response) => ({ status: response.ok ? 'observed' as const : 'unavailable' as const, data: response.ok ? await response.json() : null })),
    fetch(`${onchain}/networks/solana/tokens/So11111111111111111111111111111111111111112/info`, { headers }).then(async (response) => ({ status: response.ok ? 'observed' as const : 'unavailable' as const, data: response.ok ? await response.json() : null })),
    fetch(`${base}/derivatives?include_tickers=unexpired`, { headers }).then(async (response) => ({ status: response.ok ? 'observed' as const : 'unavailable' as const, data: response.ok ? await response.json() : null })),
  ]);
  const analystResult = (index: number) => analyst[index]?.status === 'fulfilled' ? analyst[index].value : { status: 'unavailable' as const, data: null };
  return { source: 'CoinGecko', mode: 'live', network: 'solana', observedAt: new Date().toISOString(), assets: Object.entries(body).map(([id, value]) => ({ id, symbol: names[id]?.[0] || id.toUpperCase(), name: names[id]?.[1] || id, priceUsd: value.usd ?? null, change24h: value.usd_24h_change ?? null })), attribution: 'Market observations provided by CoinGecko', coverage: { endpoint: 'simple/price + Onchain/GeckoTerminal', historicalOhlcv: true, mintKeyedDiscovery: true, liquidityEvents: Boolean(selectedPoolActivity && (selectedPoolActivity as { availability?: { liquidityEvents?: boolean } }).availability?.liquidityEvents), analystMegafilter: analystResult(0).status === 'observed', tokenSecurity: analystResult(1).status === 'observed', derivatives: analystResult(2).status === 'observed' }, analyst: { megafilter: analystResult(0), solanaTokenInfo: analystResult(1), derivatives: analystResult(2) }, pools: pools.slice(0, 12), mintKeyedPools, selectedPool, selectedPoolOhlcv, selectedPoolActivity, validity: 'observation only; no execution implied' };
}

async function fetchCoinGecko(env: Env) {
  return cachedProvider('coingecko:solana-market-surface', 30_000, () => fetchCoinGeckoUncached(env));
}

async function fetchQuoteUncached(request: Request, env: Env) {
  const url = new URL(request.url);
  const base = env.JUPITER_SWAP_BASE_URL || 'https://api.jup.ag/swap/v2';
  const params = new URLSearchParams({ inputMint: url.searchParams.get('inputMint') || 'So11111111111111111111111111111111111111112', outputMint: url.searchParams.get('outputMint') || 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', amount: url.searchParams.get('amount') || '1000000000' });
  const headers: Record<string, string> = { accept: 'application/json' };
  if (env.JUPITER_API_KEY) headers['x-api-key'] = env.JUPITER_API_KEY;
  const response = await fetch(`${base}/order?${params}`, { headers });
  const body = await response.json() as Record<string, unknown>;
  if (!response.ok) throw new Error(`Jupiter ${response.status}`);
  return { source: 'Jupiter Swap V2', mode: 'quote-only', observedAt: new Date().toISOString(), inputMint: params.get('inputMint'), outputMint: params.get('outputMint'), inputAmountRaw: String(body.inAmount ?? params.get('amount')), outAmountRaw: body.outAmount ?? null, otherAmountThresholdRaw: body.otherAmountThreshold ?? null, priceImpactPct: body.priceImpactPct ?? null, routePlanCount: Array.isArray(body.routePlan) ? body.routePlan.length : null, routePlan: Array.isArray(body.routePlan) ? body.routePlan.map((row: Record<string, any>) => ({ feeMint: row.swapInfo?.feeMint || null, feeAmountRaw: row.swapInfo?.feeAmount || null, label: row.swapInfo?.label || null })) : [], validity: 'bounded quote; not a fill' };
}

async function fetchQuote(request: Request, env: Env) {
  const url = new URL(request.url);
  const key = `jupiter:${url.searchParams.get('inputMint') || 'SOL'}:${url.searchParams.get('outputMint') || 'USDC'}:${url.searchParams.get('amount') || '1000000000'}`;
  return cachedProvider(key, 5_000, () => fetchQuoteUncached(request, env));
}

async function fetchHeliusSwapAudit(env: Env, wallet: string, limit: number) {
  if (!env.HELIUS_API_KEY) throw new Error('helius_api_key_unavailable');
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) throw new Error('invalid_wallet_address');
  const url = `https://api.helius.xyz/v0/addresses/${encodeURIComponent(wallet)}/transactions?api-key=${encodeURIComponent(env.HELIUS_API_KEY)}&limit=${Math.min(20, Math.max(1, limit))}`;
  const response = await fetch(url, { headers: { accept: 'application/json' } });
  const body = await response.json() as unknown;
  if (!response.ok || !Array.isArray(body)) throw new Error(`Helius ${response.status}`);
  return body.filter((transaction: any) => transaction?.type === 'SWAP' || transaction?.transactionError === null || Array.isArray(transaction?.tokenTransfers)).map((transaction: any) => ({ signature: transaction.signature || null, slot: transaction.slot || null, timestamp: transaction.timestamp ? new Date(Number(transaction.timestamp) * 1000).toISOString() : null, type: transaction.type || 'UNKNOWN', feeLamports: transaction.fee || null, nativeTransfers: Array.isArray(transaction.nativeTransfers) ? transaction.nativeTransfers.slice(0, 20) : [], tokenTransfers: Array.isArray(transaction.tokenTransfers) ? transaction.tokenTransfers.slice(0, 40) : [], transactionError: transaction.transactionError ?? null, source: 'Helius enhanced transaction observation', explorer: transaction.signature ? `https://solscan.io/tx/${transaction.signature}` : null }));
}

async function sha256(value: string) {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  return `{${Object.keys(value as Record<string, unknown>).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`).join(',')}}`;
}

async function canonicalDigest(value: unknown) {
  return sha256(canonicalJson(value));
}

async function runStatements(env: Env, statements: D1Statement[]) {
  if (!env.DB) throw new Error('private_persistence_unavailable');
  if (env.DB.batch) return env.DB.batch(statements);
  const results: unknown[] = [];
  for (const statement of statements) results.push(await statement.run());
  return results;
}

function base64UrlBytes(value: string) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4);
  const binary = atob(normalized);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function base64UrlJson<T>(value: string) {
  return JSON.parse(new TextDecoder().decode(base64UrlBytes(value))) as T;
}

function base58Decode(value: string) {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let number = 0n;
  for (const character of value) {
    const index = alphabet.indexOf(character);
    if (index < 0) throw new Error('invalid base58');
    number = number * 58n + BigInt(index);
  }
  const bytes: number[] = [];
  while (number > 0n) { bytes.unshift(Number(number & 255n)); number >>= 8n; }
  for (const character of value) if (character === '1') bytes.unshift(0); else break;
  return new Uint8Array(bytes);
}

type PrivyClaims = { sub?: string; aud?: string | string[]; iss?: string; exp?: number; nbf?: number };
type PrivyJwk = { kid?: string; kty: string; alg?: string; n?: string; e?: string; crv?: string; x?: string; y?: string };
let privyKeys: { expiresAt: number; keys: PrivyJwk[] } | null = null;

async function verifyPrivyAccessToken(token: string, env: Env) {
  if (!env.PRIVY_APP_ID || !env.PRIVY_APP_SECRET) throw new Error('privy_server_credentials_unavailable');
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('invalid_privy_token');
  const header = base64UrlJson<{ alg?: string; kid?: string }>(parts[0]);
  const claims = base64UrlJson<PrivyClaims>(parts[1]);
  const now = Math.floor(Date.now() / 1000);
  if (!claims.sub || !claims.exp || claims.exp <= now || (claims.nbf && claims.nbf > now)) throw new Error('expired_privy_token');
  const issuer = claims.iss || '';
  if (issuer && !issuer.includes('privy.io')) throw new Error('invalid_privy_issuer');
  const audience = Array.isArray(claims.aud) ? claims.aud : claims.aud ? [claims.aud] : [];
  if (audience.length && !audience.includes(env.PRIVY_APP_ID)) throw new Error('invalid_privy_audience');
  if (!privyKeys || privyKeys.expiresAt <= Date.now()) {
    const response = await fetch(`https://auth.privy.io/api/v1/apps/${encodeURIComponent(env.PRIVY_APP_ID)}/jwks`, { headers: { accept: 'application/json' } });
    if (!response.ok) throw new Error('privy_jwks_unavailable');
    const body = await response.json() as { keys?: PrivyJwk[] };
    privyKeys = { expiresAt: Date.now() + 300_000, keys: body.keys || [] };
  }
  const jwk = privyKeys.keys.find((key) => key.kid === header.kid) || privyKeys.keys[0];
  if (!jwk) throw new Error('privy_signing_key_not_found');
  const algorithm = header.alg === 'RS256' ? { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } : header.alg === 'ES256' ? { name: 'ECDSA', namedCurve: 'P-256' } : null;
  if (!algorithm) throw new Error('unsupported_privy_algorithm');
  const key = await crypto.subtle.importKey('jwk', jwk as JsonWebKey, algorithm, false, ['verify']);
  const verified = header.alg === 'RS256'
    ? await crypto.subtle.verify({ name: 'RSASSA-PKCS1-v1_5' }, key, base64UrlBytes(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`))
    : await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, base64UrlBytes(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!verified) throw new Error('invalid_privy_signature');
  return claims;
}

async function sessionOwner(request: Request, env: Env) {
  if (!env.DB) return null;
  const authorization = request.headers.get('authorization') || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
  if (!token || token.length < 32 || token.length > 256) return null;
  const tokenHash = await sha256(token);
  const rows = await env.DB.prepare('SELECT owner_key, expires_at, revoked_at FROM workspace_sessions WHERE token_hash = ?').bind(tokenHash).all();
  const session = rows.results?.[0] as { owner_key?: string; expires_at?: string; revoked_at?: string } | undefined;
  const ownerKey = session?.owner_key;
  if (session?.revoked_at || (session?.expires_at && Date.parse(session.expires_at) <= Date.now())) return null;
  if (!ownerKey) return null;
  await env.DB.prepare('UPDATE workspace_sessions SET last_seen_at = ? WHERE token_hash = ?').bind(new Date().toISOString(), tokenHash).run();
  return ownerKey;
}

async function withinRateLimit(env: Env, ownerKey: string, route: string) {
  if (!env.DB) return false;
  const windowStart = Math.floor(Date.now() / 60000) * 60000;
  const rows = await env.DB.prepare('SELECT request_count FROM rate_limits WHERE owner_key = ? AND route = ? AND window_start = ?').bind(ownerKey, route, windowStart).all();
  const count = Number((rows.results?.[0] as { request_count?: number } | undefined)?.request_count || 0);
  if (count >= 60) return false;
  await env.DB.prepare('INSERT INTO rate_limits (owner_key, route, window_start, request_count) VALUES (?, ?, ?, 1) ON CONFLICT(owner_key, route, window_start) DO UPDATE SET request_count = request_count + 1').bind(ownerKey, route, windowStart).run();
  return true;
}

async function readJsonBounded(request: Request, maxBytes = 120000) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > maxBytes) throw new Error('payload_too_large');
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) throw new Error('payload_too_large');
  return JSON.parse(text) as Record<string, unknown>;
}

function asString(value: unknown, field: string, max = 180) {
  if (typeof value !== 'string' || !value || value.length > max) throw new Error(`${field}_invalid`);
  return value;
}

function tokenPrice(markets: any, mint: string) {
  if (mint === 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v') return 1;
  const asset = markets.assets?.find((item: any) => item.id === 'solana' && mint === 'So11111111111111111111111111111111111111112');
  return asset?.priceUsd ?? null;
}

function routeFeesE12(quote: any, solPrice: number | null) {
  if (!Array.isArray(quote.routePlan)) return null;
  let total = 0n;
  for (const fee of quote.routePlan) {
    if (!fee.feeMint || !fee.feeAmountRaw) return null;
    if (fee.feeMint === 'So11111111111111111111111111111111111111112' && solPrice !== null) total += decimalToScaled(Number(fee.feeAmountRaw) / 1e9 * solPrice);
    else if (fee.feeMint === 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v') total += decimalToScaled(Number(fee.feeAmountRaw) / 1e6);
    else return null;
  }
  return total.toString();
}

function lifecycleObservation(state: ForwardExperimentState, quote: any, markets: any): ForwardObservation {
  const selectedPool = markets.selectedPool;
  return { streamId: state.streamId, sequence: state.observations.length, observedAt: quote.observedAt, inputMint: state.inputMint, outputMint: state.outputMint, inputAmountRaw: String(quote.inputAmountRaw), outputAmountRaw: quote.outAmountRaw ? String(quote.outAmountRaw) : null, priceImpactPct: quote.priceImpactPct === null || quote.priceImpactPct === undefined ? null : Number(quote.priceImpactPct), routeFeeUsdE12: routeFeesE12(quote, tokenPrice(markets, state.inputMint)), networkFeeUsdE12: null, quoteDigest: `${quote.inputAmountRaw}:${quote.outAmountRaw}:${quote.otherAmountThresholdRaw}`, reserveUsd: selectedPool?.reserveUsd ?? null, volumeUsd24h: selectedPool?.volumeUsd24h ?? null };
}

async function providerObservation(request: Request, env: Env, state: ForwardExperimentState) {
  const base = new URL(request.url);
  const quoteRequest = new Request(`${base.origin}/v1/quotes?inputMint=${encodeURIComponent(state.inputMint)}&outputMint=${encodeURIComponent(state.outputMint)}&amount=${encodeURIComponent(state.requestedInputRaw)}`);
  const [quote, markets] = await Promise.all([fetchQuote(quoteRequest, env), fetchCoinGecko(env)]);
  const observation = lifecycleObservation(state, quote, markets);
  if (observation.inputAmountRaw !== state.requestedInputRaw) throw new Error('provider_quote_amount_mismatch');
  return { quote, markets, observation };
}

async function findStream(env: Env, ownerKey: string, id: string) {
  if (!env.DB) return null;
  const rows = await env.DB.prepare("SELECT s.id, s.receipt_id, s.state, s.version FROM experiment_streams s JOIN receipts r ON r.id = s.receipt_id WHERE (s.id = ? OR json_extract(s.state, '$.id') = ?) AND r.owner_key = ?").bind(id, id, ownerKey).all();
  return rows.results?.[0] as { id: string; receipt_id: string; state: string; version: number } | undefined || null;
}

async function persistLifecycle(env: Env, ownerKey: string, receiptId: string, state: ForwardExperimentState, payload: Record<string, unknown>, isNew: boolean, expectedVersion?: number) {
  if (!env.DB) throw new Error('private_persistence_unavailable');
  const now = new Date().toISOString();
  const observationDigests = await Promise.all(state.observations.map(async (observation) => ({ sequence: observation.sequence, digest: await canonicalDigest(observation) })));
  const stateDigest = await canonicalDigest(state);
  const observationsDigest = await canonicalDigest(observationDigests);
  const payloadDigest = await canonicalDigest(payload);
  const integrity = { algorithm: 'SHA-256', canonicalization: 'sorted-json-v1', stateDigest, observationsDigest, payloadDigest };
  const authoritativePayload = { ...payload, integrity };
  const raw = JSON.stringify(authoritativePayload);
  const statements: D1Statement[] = [];
  if (isNew) {
    statements.push(env.DB.prepare('INSERT INTO receipts (id, owner_key, mode, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(receiptId, ownerKey, 'paper', raw, now, now));
    statements.push(env.DB.prepare('INSERT INTO experiments (id, workspace_id, mode, payload, created_at) VALUES (?, ?, ?, ?, ?)').bind(state.id, ownerKey, 'paper', raw, now));
    statements.push(env.DB.prepare('INSERT INTO experiment_streams (id, workspace_id, receipt_id, state, version, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)').bind(state.streamId, ownerKey, receiptId, JSON.stringify(state), now, now));
  } else {
    statements.push(env.DB.prepare('UPDATE receipts SET payload = ?, updated_at = ? WHERE id = ? AND owner_key = ?').bind(raw, now, receiptId, ownerKey));
    statements.push(env.DB.prepare('UPDATE experiments SET payload = ? WHERE id = ? AND workspace_id = ?').bind(raw, state.id, ownerKey));
    const streamUpdate = expectedVersion === undefined
      ? env.DB.prepare('UPDATE experiment_streams SET state = ?, version = version + 1, updated_at = ? WHERE id = ?').bind(JSON.stringify(state), now, state.streamId)
      : env.DB.prepare('UPDATE experiment_streams SET state = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?').bind(JSON.stringify(state), now, state.streamId, expectedVersion);
    statements.push(streamUpdate);
  }
  const last = state.observations.at(-1);
  if (last) {
    const lastDigest = observationDigests.find((item) => item.sequence === last.sequence)?.digest;
    statements.push(env.DB.prepare('INSERT OR IGNORE INTO experiment_observations (stream_id, sequence, observed_at, payload, payload_digest, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(state.streamId, last.sequence, last.observedAt, JSON.stringify(last), lastDigest, now));
    for (const policy of state.policies) statements.push(env.DB.prepare('INSERT OR IGNORE INTO experiment_policy_events (stream_id, policy_id, event_sequence, event_type, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(state.streamId, policy.id, last.sequence, policy.status, JSON.stringify(policy), now));
  }
  statements.push(isNew
    ? env.DB.prepare('INSERT INTO receipt_integrity (receipt_id, state_digest, observations_digest, payload_digest, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(receiptId, stateDigest, observationsDigest, payloadDigest, now, now)
    : env.DB.prepare('UPDATE receipt_integrity SET state_digest = ?, observations_digest = ?, payload_digest = ?, updated_at = ? WHERE receipt_id = ?').bind(stateDigest, observationsDigest, payloadDigest, now, receiptId));
  const results = await runStatements(env, statements);
  if (!isNew && expectedVersion !== undefined) {
    const streamResult = results[2] as { meta?: { changes?: number } } | undefined;
    if (!streamResult?.meta?.changes) throw new Error('concurrent_update_retry');
  }
  return { payload: authoritativePayload, integrity };
}

async function savedIdempotency(env: Env, ownerKey: string, route: string, key: string, requestDigest?: string) {
  const rows = await env.DB?.prepare('SELECT response_status, response_payload, request_digest FROM idempotency_keys WHERE owner_key = ? AND route = ? AND idempotency_key = ?').bind(ownerKey, route, key).all();
  const row = rows?.results?.[0] as { response_status?: number; response_payload?: string; request_digest?: string } | undefined;
  if (row?.request_digest && requestDigest && row.request_digest !== requestDigest) throw new Error('idempotency_key_payload_mismatch');
  return row?.response_status && row.response_payload ? { status: row.response_status, payload: JSON.parse(row.response_payload) } : null;
}

async function saveIdempotency(env: Env, ownerKey: string, route: string, key: string, status: number, payload: unknown, requestDigest?: string) {
  await env.DB?.prepare('INSERT OR IGNORE INTO idempotency_keys (owner_key, route, idempotency_key, request_digest, response_status, response_payload, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(ownerKey, route, key, requestDigest || null, status, JSON.stringify(payload), new Date().toISOString()).run();
}

function validateDecisionTicket(body: Record<string, unknown>) {
  const inputs = body.inputs as Record<string, unknown> | undefined;
  const observations = body.observations as Record<string, unknown> | undefined;
  const calculations = body.calculations as Record<string, unknown> | undefined;
  if (!inputs || !observations || !calculations) throw new Error('decision_ticket_sections_required');
  const market = observations.market as Record<string, unknown> | undefined;
  if (!market || market.source !== 'CoinGecko' || typeof market.observedAt !== 'string') throw new Error('coingecko_observation_required');
  const marketAge = Date.now() - Date.parse(market.observedAt);
  if (!Number.isFinite(marketAge) || marketAge < 0 || marketAge > 15 * 60_000) throw new Error('coingecko_observation_stale');
  const quoteActions = observations.quoteActions as Record<string, Record<string, unknown>> | undefined;
  if (!quoteActions || Object.keys(quoteActions).length === 0) throw new Error('quote_actions_required');
  const seenDigests = new Set<string>();
  for (const [actionId, quote] of Object.entries(quoteActions)) {
    if (quote.source !== 'Jupiter Swap V2' || quote.validity !== 'bounded quote; not a fill') throw new Error(`quote_not_bounded:${actionId}`);
    if (typeof quote.observedAt !== 'string' || Date.now() - Date.parse(quote.observedAt) > 15 * 60_000) throw new Error(`quote_stale:${actionId}`);
    if (typeof quote.inputAmountRaw !== 'string' || !/^\d+$/.test(quote.inputAmountRaw) || BigInt(quote.inputAmountRaw) <= 0n) throw new Error(`quote_input_invalid:${actionId}`);
    if (typeof quote.outAmountRaw !== 'string' || !/^\d+$/.test(quote.outAmountRaw) || BigInt(quote.outAmountRaw) <= 0n) throw new Error(`quote_output_invalid:${actionId}`);
    const digest = typeof quote.quoteDigest === 'string' ? quote.quoteDigest : `${quote.inputAmountRaw}:${quote.outAmountRaw}:${quote.otherAmountThresholdRaw || ''}`;
    if (seenDigests.has(digest)) throw new Error(`quote_reused_across_actions:${actionId}`);
    seenDigests.add(digest);
  }
  const transitions = calculations.transitions;
  if (!Array.isArray(transitions) || transitions.length !== 6) throw new Error('six_alternative_transitions_required');
  const ids = new Set<string>();
  for (const transition of transitions as Array<Record<string, unknown>>) {
    const id = asString(transition.id, 'transition_id', 40);
    if (ids.has(id)) throw new Error('duplicate_transition');
    ids.add(id);
    const provenance = transition.provenanceQuoteIds;
    if (!Array.isArray(provenance)) throw new Error(`transition_provenance_required:${id}`);
    for (const quoteId of provenance) {
      if (typeof quoteId !== 'string' || !quoteActions[quoteId]) throw new Error(`transition_quote_missing:${id}`);
      if (typeof transition.requestedInputRaw === 'string' && transition.requestedInputRaw !== quoteActions[quoteId].inputAmountRaw) throw new Error(`transition_quote_amount_mismatch:${id}`);
    }
    const costStatus = transition.costStatus;
    const benefitStatus = transition.benefitStatus;
    if (costStatus === 'unknown' && transition.costUsdE12 !== null) throw new Error(`unknown_cost_must_be_null:${id}`);
    if (benefitStatus === 'unknown' && transition.benefitUsdE12 !== null) throw new Error(`unknown_benefit_must_be_null:${id}`);
  }
  if (ids.size !== 6) throw new Error('alternative_identity_incomplete');
  const horizonDays = Math.min(30, Math.max(1, Math.round(Number(inputs.horizonDays))));
  if (!Number.isFinite(horizonDays)) throw new Error('horizon_invalid');
  return { inputs, observations, calculations, horizonDays };
}

export default {
  async fetch(request: Request, env: Env) {
    const origin = corsOrigin(request, env);
    if (request.method === 'OPTIONS') return json(null, 204, origin);
    const url = new URL(request.url);
    if (url.pathname === '/' || url.pathname === '/v1/health') return json({ status: 'ok', product: 'keel-capital-decision-lab', backend: 'Cloudflare Workers + D1', modes: { paper: env.ENABLE_PAPER !== 'false', liveIntelligence: true, liveSpot: env.ENABLE_LIVE_SPOT === 'true', liveLp: env.ENABLE_LIVE_LP === 'true', livePerps: env.ENABLE_LIVE_PERPS === 'true' }, gates: { backendSigning: false, mainnetSend: false, userSignatureRequired: true }, generatedAt: new Date().toISOString() }, 200, origin);
    if (url.pathname === '/v1/session' && request.method === 'POST') {
      if (!env.DB) return json({ error: 'private_persistence_unavailable' }, 503, origin);
      let sessionBody: Record<string, unknown> = {};
      try { sessionBody = await readJsonBounded(request, 16_000); } catch { return json({ error: 'invalid_json' }, 400, origin); }
      let authMethod = 'anonymous-paper';
      let ownerSeed = `anonymous:${crypto.randomUUID()}`;
      if (typeof sessionBody.privyAccessToken === 'string') {
        try {
          const claims = await verifyPrivyAccessToken(sessionBody.privyAccessToken, env);
          ownerSeed = `privy:${claims.sub}`;
          authMethod = 'privy';
        } catch (error) {
          return json({ error: 'privy_authentication_failed', detail: safeError(error) }, 401, origin);
        }
      }
      const token = `${crypto.randomUUID()}${crypto.randomUUID()}`;
      const tokenHash = await sha256(token);
      const ownerKey = await sha256(ownerSeed);
      const now = new Date().toISOString();
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      await env.DB.prepare('INSERT INTO workspace_sessions (token_hash, owner_key, created_at, last_seen_at, expires_at, auth_method) VALUES (?, ?, ?, ?, ?, ?)').bind(tokenHash, ownerKey, now, now, expiresAt, authMethod).run();
      await env.DB.prepare("INSERT OR IGNORE INTO workspaces (id, owner_address, mode, created_at) VALUES (?, NULL, 'paper', ?)").bind(ownerKey, now).run();
      return json({ token, authMode: authMethod, privyConfigured: Boolean(env.PRIVY_APP_ID && env.PRIVY_APP_SECRET), expiresAt, walletVerification: 'challenge-required' }, 201, origin);
    }
    if (url.pathname === '/v1/session' && request.method === 'DELETE') {
      if (!env.DB) return json({ error: 'private_persistence_unavailable' }, 503, origin);
      const authorization = request.headers.get('authorization') || '';
      const token = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
      if (!token) return json({ error: 'workspace_session_required' }, 401, origin);
      const tokenHash = await sha256(token);
      const changed = await env.DB.prepare('UPDATE workspace_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL').bind(new Date().toISOString(), tokenHash).run() as { meta?: { changes?: number } };
      return json({ revoked: Boolean(changed.meta?.changes) }, 200, origin);
    }
    if (url.pathname === '/v1/wallet/challenge' && request.method === 'POST') {
      if (!env.DB) return json({ error: 'private_persistence_unavailable' }, 503, origin);
      const ownerKey = await sessionOwner(request, env);
      if (!ownerKey) return json({ error: 'workspace_session_required' }, 401, origin);
      let body: Record<string, unknown>;
      try { body = await readJsonBounded(request, 8_000); } catch { return json({ error: 'invalid_json' }, 400, origin); }
      const walletAddress = typeof body.walletAddress === 'string' ? body.walletAddress : '';
      let publicKey: Uint8Array;
      try { publicKey = base58Decode(walletAddress); } catch { return json({ error: 'invalid_wallet_address' }, 400, origin); }
      if (publicKey.length !== 32) return json({ error: 'invalid_wallet_address' }, 400, origin);
      const id = crypto.randomUUID();
      const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
      const message = `KEEL wallet ownership challenge\nChallenge: ${id}\nWallet: ${walletAddress}\nExpires: ${expiresAt}`;
      await env.DB.prepare('INSERT INTO wallet_challenges (id, owner_key, wallet_address, message, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, ownerKey, walletAddress, message, expiresAt, new Date().toISOString()).run();
      return json({ challengeId: id, walletAddress, message, expiresAt, signatureEncoding: 'base58', proof: 'Ed25519 over UTF-8 message' }, 201, origin);
    }
    if (url.pathname === '/v1/wallet/verify' && request.method === 'POST') {
      if (!env.DB) return json({ error: 'private_persistence_unavailable' }, 503, origin);
      const ownerKey = await sessionOwner(request, env);
      if (!ownerKey) return json({ error: 'workspace_session_required' }, 401, origin);
      let body: Record<string, unknown>;
      try { body = await readJsonBounded(request, 16_000); } catch { return json({ error: 'invalid_json' }, 400, origin); }
      const challengeId = typeof body.challengeId === 'string' ? body.challengeId : '';
      const signature = typeof body.signature === 'string' ? body.signature : '';
      const rows = await env.DB.prepare('SELECT id, wallet_address, message, expires_at, used_at FROM wallet_challenges WHERE id = ? AND owner_key = ?').bind(challengeId, ownerKey).all();
      const challenge = rows.results?.[0] as { id: string; wallet_address: string; message: string; expires_at: string; used_at?: string } | undefined;
      if (!challenge || challenge.used_at || Date.parse(challenge.expires_at) <= Date.now()) return json({ error: 'challenge_expired' }, 400, origin);
      try {
        const publicKey = base58Decode(challenge.wallet_address);
        const signatureBytes = base58Decode(signature);
        const key = await crypto.subtle.importKey('raw', publicKey, { name: 'Ed25519' }, false, ['verify']);
        const verified = await crypto.subtle.verify({ name: 'Ed25519' }, key, signatureBytes, new TextEncoder().encode(challenge.message));
        if (!verified) return json({ error: 'wallet_signature_invalid' }, 401, origin);
      } catch { return json({ error: 'wallet_signature_invalid' }, 401, origin); }
      const now = new Date().toISOString();
      await env.DB.prepare('UPDATE wallet_challenges SET used_at = ? WHERE id = ?').bind(now, challenge.id).run();
      await env.DB.prepare('UPDATE workspace_sessions SET wallet_address = ? WHERE owner_key = ? AND revoked_at IS NULL').bind(challenge.wallet_address, ownerKey).run();
      await env.DB.prepare('UPDATE workspaces SET owner_address = ? WHERE id = ?').bind(challenge.wallet_address, ownerKey).run();
      return json({ verified: true, walletAddress: challenge.wallet_address, verifiedAt: now }, 200, origin);
    }
    if (url.pathname === '/v1/markets') {
      try { return json(await fetchCoinGecko(env), 200, origin); } catch (error) { return json({ source: 'CoinGecko', status: 'unavailable', message: 'No fresh observation; market-aware decisions are paused.', detail: safeError(error) }, 200, origin); }
    }
    if (url.pathname === '/v1/audit/swaps' && request.method === 'GET') {
      try {
        const wallet = url.searchParams.get('wallet') || '';
        const transactions = await fetchHeliusSwapAudit(env, wallet, Number(url.searchParams.get('limit') || 20));
        return json({ source: 'Helius', mode: 'read-only-finalized-observation', wallet, transactions, benchmark: { status: 'not-run', note: 'Benchmark attribution requires timestamp-aligned CoinGecko asset observations and is never inferred from transaction metadata alone.' }, evidenceClass: 'confirmed-mainnet-observation; no transaction is submitted' }, 200, origin);
      } catch (error) { return json({ source: 'Helius', status: 'unavailable', error: safeError(error), message: 'No finalized swap audit is available; no execution quality is inferred.' }, 200, origin); }
    }
    if (url.pathname === '/v1/quotes') {
      try { return json(await fetchQuote(request, env), 200, origin); } catch (error) { return json({ source: 'Jupiter Swap V2', status: 'unavailable', message: 'No bounded quote; no paper fill is created.', detail: safeError(error) }, 200, origin); }
    }
    if (url.pathname === '/v1/execution/capacity' && request.method === 'GET') {
      try {
        const inputMint = url.searchParams.get('inputMint') || 'So11111111111111111111111111111111111111112';
        const outputMint = url.searchParams.get('outputMint') || 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
        const amounts = [...new Set((url.searchParams.get('amounts') || '100000000,500000000,1000000000').split(',').map((amount) => amount.trim()).filter((amount) => /^\d+$/.test(amount) && BigInt(amount) > 0n))].slice(0, 8);
        if (!amounts.length) return json({ error: 'positive_raw_amounts_required' }, 400, origin);
        const [markets, ...quotes] = await Promise.all([fetchCoinGecko(env), ...amounts.map((amount) => fetchQuote(new Request(`${url.origin}/v1/quotes?inputMint=${encodeURIComponent(inputMint)}&outputMint=${encodeURIComponent(outputMint)}&amount=${amount}`), env))]);
        const inputPrice = tokenPrice(markets, inputMint);
        const inputDecimals = inputMint === 'So11111111111111111111111111111111111111112' ? 9 : inputMint === 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' ? 6 : null;
        const curve = buildExecutionCapacityCurve({ inputMint, outputMint, quotes: quotes.map((quote) => ({ quoteId: `${quote.inputAmountRaw}:${quote.outAmountRaw}`, inputMint: String(quote.inputMint), outputMint: String(quote.outputMint), inputAmountRaw: String(quote.inputAmountRaw), outputAmountRaw: quote.outAmountRaw ? String(quote.outAmountRaw) : null, notionalUsd: inputPrice !== null && inputDecimals !== null ? Number(BigInt(String(quote.inputAmountRaw))) / 10 ** inputDecimals * inputPrice : null, observedAt: String(quote.observedAt), priceImpactPct: quote.priceImpactPct === null || quote.priceImpactPct === undefined ? null : Number(quote.priceImpactPct), routeFeeUsd: routeFeesE12(quote, inputPrice) === null ? null : Number(BigInt(routeFeesE12(quote, inputPrice) as string)) / 1e12, networkFeeUsd: null })) });
        return json({ source: 'Jupiter Swap V2 + CoinGecko', mode: 'quote-only', observedAt: new Date().toISOString(), curve, quotes, attribution: 'CoinGecko market observations and Jupiter size-specific bounded quotes; no fills claimed.' }, 200, origin);
      } catch (error) { return json({ source: 'Jupiter Swap V2 + CoinGecko', status: 'unavailable', error: safeError(error), message: 'Capacity curve unavailable; no size is treated as executable.' }, 200, origin); }
    }
    if (url.pathname === '/v1/decisions' && request.method === 'POST') {
      const ownerKey = await sessionOwner(request, env);
      if (!ownerKey) return json({ error: 'workspace_session_required' }, 401, origin);
      if (!(await withinRateLimit(env, ownerKey, 'decisions'))) return json({ error: 'rate_limited' }, 429, origin);
      let body: Record<string, unknown>;
      try { body = await readJsonBounded(request); } catch { return json({ error: 'invalid_json' }, 400, origin); }
      const idempotencyKey = request.headers.get('idempotency-key') || (typeof body.idempotencyKey === 'string' ? body.idempotencyKey : crypto.randomUUID());
      const requestDigest = await canonicalDigest(body);
      let previous: { status: number; payload: unknown } | null = null;
      try { previous = await savedIdempotency(env, ownerKey, 'decisions', idempotencyKey, requestDigest); } catch (error) { return json({ error: 'idempotency_key_payload_mismatch', detail: safeError(error) }, 409, origin); }
      if (previous) return json(previous.payload, previous.status, origin);
      try {
        const ticket = validateDecisionTicket(body);
        const transitions = ticket.calculations.transitions as Array<Record<string, unknown>>;
        const byId = (field: string) => Object.fromEntries(transitions.map((row) => [String(row.id), row[field] === null || row[field] === undefined ? null : asString(row[field], field, 100)]));
        const costByAlternativeUsdE12 = byId('costUsdE12') as Record<string, string | null>;
        const expectedBenefitByAlternativeUsdE12 = byId('benefitUsdE12') as Record<string, string | null>;
        const riskByAlternativeUsdE12 = byId('riskUsdE12') as Record<string, string | null>;
        const riskReductionByAlternativeUsdE12 = byId('riskReductionUsdE12') as Record<string, string | null>;
        const liquidityReleaseByAlternativeUsdE12 = byId('liquidityReleaseUsdE12') as Record<string, string | null>;
        const objective = ticket.inputs.objective === 'fee-income' || ticket.inputs.objective === 'liquidity-release' || ticket.inputs.objective === 'risk-reduction' ? ticket.inputs.objective : 'risk-adjusted-capital';
        const result = evaluateDecision({ objective, startingEquityUsdE12: asString(ticket.inputs.startingEquityUsdE12, 'startingEquityUsdE12', 100), migrationCostUsdE12: costByAlternativeUsdE12.migrate, dailyFeeDeltaUsdE12: typeof ticket.calculations.dailyFeeDeltaUsdE12 === 'string' ? ticket.calculations.dailyFeeDeltaUsdE12 : null, hedgeCostUsdE12: costByAlternativeUsdE12['stay-hedge'], hedgeDownsideOffsetUsdE12: riskReductionByAlternativeUsdE12['stay-hedge'] === undefined ? null : riskReductionByAlternativeUsdE12['stay-hedge'], horizonDays: ticket.horizonDays, stayCostUsdE12: costByAlternativeUsdE12.stay, withdrawCostUsdE12: costByAlternativeUsdE12.withdraw, reduceCostUsdE12: costByAlternativeUsdE12.reduce, costByAlternativeUsdE12, costStatusByAlternative: Object.fromEntries(transitions.map((row) => [String(row.id), row.costStatus === 'modeled' || row.costStatus === 'zero' || row.costStatus === 'unknown' ? row.costStatus : 'observed'])), benefitStatusByAlternative: Object.fromEntries(transitions.map((row) => [String(row.id), row.benefitStatus === 'modeled' || row.benefitStatus === 'zero' || row.benefitStatus === 'unknown' ? row.benefitStatus : 'observed'])), expectedBenefitByAlternativeUsdE12, riskByAlternativeUsdE12, riskReductionByAlternativeUsdE12, liquidityReleaseByAlternativeUsdE12 });
        const decisionId = typeof body.id === 'string' ? body.id : `decision_${crypto.randomUUID()}`;
        const receiptId = `receipt_${decisionId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
        const now = new Date().toISOString();
        const payload = { receiptVersion: 'decision-v1', authoritative: true, source: 'server-validated', calculationVersion: result.version, decisionId, receiptId, objective, inputs: ticket.inputs, observations: ticket.observations, calculations: ticket.calculations, result, createdAt: now };
        await env.DB?.prepare('INSERT INTO decisions (id, workspace_id, mode, objective, horizon_days, policy_version, observation_ids, payload, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(decisionId, ownerKey, 'live-intelligence', objective, ticket.horizonDays, result.version, JSON.stringify(Object.keys(ticket.observations.quoteActions as Record<string, unknown>)), JSON.stringify(payload), now).run();
        await env.DB?.prepare('INSERT INTO receipts (id, owner_key, mode, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(receiptId, ownerKey, 'live-intelligence', JSON.stringify(payload), now, now).run();
        const response = { decisionId, receiptId, mode: 'live-intelligence', authoritative: true, calculationVersion: result.version, result, persisted: Boolean(env.DB), createdAt: now };
        await saveIdempotency(env, ownerKey, 'decisions', idempotencyKey, 201, response, requestDigest);
        return json(response, 201, origin);
      } catch (error) { return json({ error: 'decision_ticket_rejected', detail: safeError(error) }, 400, origin); }
    }
    if (url.pathname.startsWith('/v1/decisions/') && url.pathname.endsWith('/outcome') && request.method === 'POST') {
      const ownerKey = await sessionOwner(request, env);
      if (!ownerKey) return json({ error: 'workspace_session_required' }, 401, origin);
      const decisionId = decodeURIComponent(url.pathname.slice('/v1/decisions/'.length, -'/outcome'.length));
      const rows = await env.DB?.prepare('SELECT id, created_at FROM decisions WHERE id = ? AND workspace_id = ?').bind(decisionId, ownerKey).all();
      const decision = rows?.results?.[0] as { id: string; created_at: string } | undefined;
      if (!decision) return json({ error: 'decision_not_found' }, 404, origin);
      let body: Record<string, unknown>;
      try { body = await readJsonBounded(request, 40_000); } catch { return json({ error: 'invalid_json' }, 400, origin); }
      const observedAt = typeof body.observedAt === 'string' ? body.observedAt : new Date().toISOString();
      if (Date.parse(observedAt) <= Date.parse(decision.created_at)) return json({ error: 'outcome_must_be_later_than_decision' }, 400, origin);
      await env.DB?.prepare('INSERT OR IGNORE INTO decision_outcomes (decision_id, observed_at, payload, created_at) VALUES (?, ?, ?, ?)').bind(decisionId, observedAt, JSON.stringify(body), new Date().toISOString()).run();
      return json({ decisionId, observedAt, persisted: Boolean(env.DB), status: 'subsequent-outcome-recorded' }, 201, origin);
    }
    if (url.pathname.startsWith('/v1/decisions/') && request.method === 'GET') {
      const ownerKey = await sessionOwner(request, env);
      if (!ownerKey) return json({ error: 'workspace_session_required' }, 401, origin);
      const decisionId = decodeURIComponent(url.pathname.slice('/v1/decisions/'.length));
      const rows = await env.DB?.prepare('SELECT id, payload, created_at FROM decisions WHERE id = ? AND workspace_id = ?').bind(decisionId, ownerKey).all();
      const decision = rows?.results?.[0] as { id: string; payload: string; created_at: string } | undefined;
      return decision ? json({ decision: JSON.parse(decision.payload), createdAt: decision.created_at }, 200, origin) : json({ error: 'decision_not_found' }, 404, origin);
    }
    if (url.pathname === '/v1/experiments' && request.method === 'POST') {
      if (env.ENABLE_PAPER === 'false') return json({ error: 'paper_mode_disabled' }, 403, origin);
      const ownerKey = await sessionOwner(request, env);
      if (!ownerKey) return json({ error: 'workspace_session_required' }, 401, origin);
      if (!(await withinRateLimit(env, ownerKey, 'experiments'))) return json({ error: 'rate_limited' }, 429, origin);
      let body: Record<string, unknown>;
      try { body = await readJsonBounded(request); } catch (error) { return json({ error: safeError(error) === 'Error: payload_too_large' ? 'payload_too_large' : 'invalid_json' }, 400, origin); }
      const action = typeof body.action === 'string' ? body.action : 'legacy';
      const idempotencyKey = request.headers.get('idempotency-key') || (typeof body.idempotencyKey === 'string' ? body.idempotencyKey : `${action}:${String(body.receiptId || body.id || crypto.randomUUID())}`);
      const requestDigest = await canonicalDigest(body);
      let previous: { status: number; payload: unknown } | null = null;
      try { previous = await savedIdempotency(env, ownerKey, 'experiments', idempotencyKey, requestDigest); } catch (error) { return json({ error: 'idempotency_key_payload_mismatch', detail: safeError(error) }, 409, origin); }
      if (previous) return json(previous.payload, previous.status, origin);
      if (action === 'legacy') {
        const id = typeof body.receiptId === 'string' && body.receiptId.length >= 8 ? body.receiptId : typeof body.id === 'string' && body.id.length >= 8 ? body.id : crypto.randomUUID();
        const rawPayload = typeof body.payload === 'string' ? body.payload : JSON.stringify(body.payload ?? body);
        if (rawPayload.length > 110000) return json({ error: 'payload_too_large' }, 400, origin);
        const now = new Date().toISOString();
        try {
          await env.DB?.prepare("INSERT OR IGNORE INTO workspaces (id, owner_address, mode, created_at) VALUES (?, NULL, 'paper', ?)").bind(ownerKey, now).run();
          await env.DB?.prepare('INSERT OR IGNORE INTO receipts (id, owner_key, mode, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, ownerKey, 'paper', JSON.stringify({ receiptVersion: 'legacy-unvalidated', payload: rawPayload }), now, now).run();
          await env.DB?.prepare('INSERT OR IGNORE INTO experiments (id, workspace_id, mode, payload, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, ownerKey, 'paper', rawPayload, now).run();
        } catch (error) { return json({ error: 'persistence_failed', detail: safeError(error) }, 500, origin); }
        const response = { id, receiptId: id, mode: 'paper', persisted: Boolean(env.DB), createdAt: now, state: 'legacy-unvalidated', authoritative: false, next: 'Use action=start with the forward paper lifecycle contract.' };
        await saveIdempotency(env, ownerKey, 'experiments', idempotencyKey, 201, response, requestDigest);
        return json(response, 201, origin);
      }
      try {
        if (action === 'start') {
          const requestBody = (body.experiment || body) as Record<string, unknown>;
          const id = typeof requestBody.id === 'string' ? requestBody.id : `paper_${crypto.randomUUID()}`;
          const receiptId = typeof requestBody.receiptId === 'string' ? requestBody.receiptId : `receipt_${id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
          const inputMint = asString(requestBody.inputMint, 'inputMint', 80);
          const outputMint = asString(requestBody.outputMint, 'outputMint', 80);
          const requestedInputRaw = asString(requestBody.requestedInputRaw, 'requestedInputRaw', 100);
          const requestedNotionalUsdE12 = asString(requestBody.requestedNotionalUsdE12, 'requestedNotionalUsdE12', 100);
          const startedAt = typeof requestBody.startedAt === 'string' ? requestBody.startedAt : new Date().toISOString();
          const deadlineAt = typeof requestBody.deadlineAt === 'string' ? requestBody.deadlineAt : new Date(Date.parse(startedAt) + 10 * 60_000).toISOString();
          const state = createForwardExperiment({ id, streamId: typeof requestBody.streamId === 'string' ? requestBody.streamId : `stream_${crypto.randomUUID()}`, startedAt, scheduledAt: typeof requestBody.scheduledAt === 'string' ? requestBody.scheduledAt : new Date(Date.parse(startedAt) + 60_000).toISOString(), deadlineAt, requestedNotionalUsdE12, requestedInputRaw, inputMint, outputMint, inputDecimals: Number(requestBody.inputDecimals), outputDecimals: Number(requestBody.outputDecimals) });
          const provider = await providerObservation(request, env, state);
          if (inputMint === 'So11111111111111111111111111111111111111112' && state.inputDecimals === 9) {
            const price = tokenPrice(provider.markets, inputMint);
            const expectedRaw = price === null ? null : BigInt(Math.max(1, Math.floor(Number(requestedNotionalUsdE12) / Number(1000000000000n) / price * 1e9))).toString();
            if (expectedRaw !== requestedInputRaw) throw new Error('requested_notional_does_not_match_observed_token_price');
          }
          const next = appendForwardObservation(state, provider.observation);
          const payload = { receiptVersion: next.receiptVersion, authoritative: true, source: 'server-validated', calculationVersion: next.receiptVersion, state: next, provider: { market: provider.markets, quote: provider.quote } };
          const persisted = await persistLifecycle(env, ownerKey, receiptId, next, payload, true);
          const response = { id: next.id, receiptId, streamId: next.streamId, mode: 'paper', state: next, provider: payload.provider, integrity: persisted.integrity, authoritative: true, persisted: true };
          await saveIdempotency(env, ownerKey, 'experiments', idempotencyKey, 201, response, requestDigest);
          return json(response, 201, origin);
        }
        if (action === 'observe' || action === 'outcome') {
          const experimentId = asString(body.experimentId || body.id, 'experimentId');
          const stream = await findStream(env, ownerKey, experimentId);
          if (!stream) return json({ error: 'experiment_not_found' }, 404, origin);
          let state = JSON.parse(stream.state) as ForwardExperimentState;
          if (action === 'observe') {
            const provider = await providerObservation(request, env, state);
            state = appendForwardObservation(state, provider.observation);
            const payload = { receiptVersion: state.receiptVersion, authoritative: true, source: 'server-validated', calculationVersion: state.receiptVersion, state, provider: { market: provider.markets, quote: provider.quote } };
            const persisted = await persistLifecycle(env, ownerKey, stream.receipt_id, state, payload, false, stream.version);
            const response = { id: state.id, receiptId: stream.receipt_id, streamId: state.streamId, mode: 'paper', state, provider: payload.provider, integrity: persisted.integrity, authoritative: true, persisted: true };
            await saveIdempotency(env, ownerKey, 'experiments', idempotencyKey, 200, response, requestDigest);
            return json(response, 200, origin);
          }
          const markets = await fetchCoinGecko(env);
          const pricesByMint: Record<string, number> = {};
          const inputPrice = tokenPrice(markets, state.inputMint); const outputPrice = tokenPrice(markets, state.outputMint);
          if (inputPrice !== null) pricesByMint[state.inputMint] = inputPrice;
          if (outputPrice !== null) pricesByMint[state.outputMint] = outputPrice;
          state = recordForwardOutcome(state, { markedAt: new Date().toISOString(), pricesByMint });
          const payload = { receiptVersion: state.receiptVersion, authoritative: true, source: 'server-validated', calculationVersion: state.receiptVersion, state, provider: { market: markets } };
          const persisted = await persistLifecycle(env, ownerKey, stream.receipt_id, state, payload, false, stream.version);
          const response = { id: state.id, receiptId: stream.receipt_id, streamId: state.streamId, mode: 'paper', state, provider: payload.provider, integrity: persisted.integrity, authoritative: true, persisted: true };
          await saveIdempotency(env, ownerKey, 'experiments', idempotencyKey, 200, response, requestDigest);
          return json(response, 200, origin);
        }
        return json({ error: 'unsupported_experiment_action' }, 400, origin);
      } catch (error) { return json({ error: 'experiment_lifecycle_rejected', detail: safeError(error) }, 400, origin); }
    }
    if (url.pathname.startsWith('/v1/experiments/') && request.method === 'GET') {
      const ownerKey = await sessionOwner(request, env);
      if (!ownerKey) return json({ error: 'workspace_session_required' }, 401, origin);
      const id = decodeURIComponent(url.pathname.slice('/v1/experiments/'.length));
      const stream = await findStream(env, ownerKey, id);
      return stream ? json({ id, receiptId: stream.receipt_id, streamId: stream.id, state: JSON.parse(stream.state), authoritative: true }, 200, origin) : json({ error: 'experiment_not_found' }, 404, origin);
    }
    if (url.pathname.startsWith('/v1/receipts/') && url.pathname.endsWith('/replay') && request.method === 'GET') {
      const ownerKey = await sessionOwner(request, env);
      if (!ownerKey) return json({ error: 'workspace_session_required' }, 401, origin);
      const id = decodeURIComponent(url.pathname.slice('/v1/receipts/'.length, -'/replay'.length));
      const rows = await env.DB?.prepare('SELECT id, payload, created_at, updated_at FROM receipts WHERE id = ? AND owner_key = ?').bind(id, ownerKey).all();
      const row = rows?.results?.[0] as { id: string; payload: string; created_at: string; updated_at: string } | undefined;
      if (!row) return json({ error: 'receipt_not_found' }, 404, origin);
      const payload = JSON.parse(row.payload) as { state?: ForwardExperimentState; receiptVersion?: string; integrity?: { algorithm?: string; canonicalization?: string; stateDigest?: string; observationsDigest?: string; payloadDigest?: string } };
      if (!payload.state || payload.receiptVersion !== 'keel-forward-v3') return json({ error: 'receipt_not_replayable', receiptVersion: payload.receiptVersion || 'unknown' }, 422, origin);
      const integrityRows = await env.DB?.prepare('SELECT state_digest, observations_digest, payload_digest FROM receipt_integrity WHERE receipt_id = ?').bind(row.id).all();
      const storedIntegrity = integrityRows?.results?.[0] as { state_digest?: string; observations_digest?: string; payload_digest?: string } | undefined;
      const observationRows = await env.DB?.prepare('SELECT sequence, payload_digest FROM experiment_observations WHERE stream_id = ? ORDER BY sequence ASC').bind(payload.state.streamId).all();
      const observationDigests = (observationRows?.results || []).map((item) => ({ sequence: Number((item as { sequence?: number }).sequence), digest: String((item as { payload_digest?: string }).payload_digest || '') }));
      const { integrity: _integrity, ...payloadWithoutIntegrity } = payload;
      const computedIntegrity = { stateDigest: await canonicalDigest(payload.state), observationsDigest: await canonicalDigest(observationDigests), payloadDigest: await canonicalDigest(payloadWithoutIntegrity) };
      const integrityMatches = Boolean(payload.integrity && storedIntegrity && payload.integrity.stateDigest === computedIntegrity.stateDigest && payload.integrity.observationsDigest === computedIntegrity.observationsDigest && payload.integrity.payloadDigest === computedIntegrity.payloadDigest && storedIntegrity.state_digest === computedIntegrity.stateDigest && storedIntegrity.observations_digest === computedIntegrity.observationsDigest && storedIntegrity.payload_digest === computedIntegrity.payloadDigest);
      let replayed: ForwardExperimentState;
      try { replayed = replayForwardExperiment(payload.state); } catch (error) { return json({ error: 'receipt_replay_failed', detail: safeError(error) }, 422, origin); }
      return json({ receiptId: row.id, receiptVersion: payload.receiptVersion, replayed, matchesPolicyState: JSON.stringify(replayed.policies) === JSON.stringify(payload.state.policies), integrityMatches, createdAt: row.created_at, updatedAt: row.updated_at }, 200, origin);
    }
    if (url.pathname.startsWith('/v1/receipts/') && request.method === 'GET') {
      const ownerKey = await sessionOwner(request, env);
      if (!ownerKey) return json({ error: 'workspace_session_required' }, 401, origin);
      const id = decodeURIComponent(url.pathname.slice('/v1/receipts/'.length));
      const rows = await env.DB?.prepare('SELECT id, mode, payload, created_at, updated_at FROM receipts WHERE id = ? AND owner_key = ?').bind(id, ownerKey).all();
      const receipt = rows?.results?.[0];
      return receipt ? json({ receipt }, 200, origin) : json({ error: 'receipt_not_found' }, 404, origin);
    }
    if (url.pathname === '/v1/activity') {
      const ownerKey = await sessionOwner(request, env);
      if (!ownerKey) return json({ error: 'workspace_session_required' }, 401, origin);
      if (!(await withinRateLimit(env, ownerKey, 'activity'))) return json({ error: 'rate_limited' }, 429, origin);
      const rows = await env.DB?.prepare('SELECT id, mode, payload, created_at FROM receipts WHERE owner_key = ? ORDER BY created_at DESC LIMIT 50').bind(ownerKey).all();
      return json({ entries: rows?.results || [], persisted: Boolean(env.DB) }, 200, origin);
    }
    return json({ error: 'not_found' }, 404, origin);
  },
};
