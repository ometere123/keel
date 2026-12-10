interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  run(): Promise<unknown>;
  all(): Promise<{ results?: unknown[] }>;
}

interface D1Database {
  prepare(query: string): D1Statement;
}

interface Env {
  DB?: D1Database;
  COINGECKO_API_KEY?: string;
  COINGECKO_PRO_API_KEY?: string;
  JUPITER_API_KEY?: string;
  HELIUS_API_KEY?: string;
  PRIVY_APP_ID?: string;
  ALLOWED_ORIGINS?: string;
  COINGECKO_BASE_URL?: string;
  COINGECKO_ONCHAIN_BASE_URL?: string;
  JUPITER_SWAP_BASE_URL?: string;
  ENABLE_PAPER?: string;
  ENABLE_LIVE_SPOT?: string;
  ENABLE_LIVE_LP?: string;
  ENABLE_LIVE_PERPS?: string;
}

const json = (body: unknown, status = 200, origin = '*') => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'GET,POST,OPTIONS' } });
const safeError = (error: unknown) => String(error).slice(0, 180);

function corsOrigin(request: Request, env: Env) {
  const requestOrigin = request.headers.get('origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((x) => x.trim()).filter(Boolean);
  return allowed.includes(requestOrigin) ? requestOrigin : (allowed[0] || '*');
}

async function fetchCoinGecko(env: Env) {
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
  return { source: 'CoinGecko', mode: 'live', network: 'solana', observedAt: new Date().toISOString(), assets: Object.entries(body).map(([id, value]) => ({ id, symbol: names[id]?.[0] || id.toUpperCase(), name: names[id]?.[1] || id, priceUsd: value.usd ?? null, change24h: value.usd_24h_change ?? null })), attribution: 'Market observations provided by CoinGecko', coverage: { endpoint: 'simple/price + Onchain/GeckoTerminal', historicalOhlcv: true, mintKeyedDiscovery: true, liquidityEvents: Boolean(selectedPoolActivity && (selectedPoolActivity as { availability?: { liquidityEvents?: boolean } }).availability?.liquidityEvents) }, pools: pools.slice(0, 12), mintKeyedPools, selectedPool, selectedPoolOhlcv, selectedPoolActivity, validity: 'observation only; no execution implied' };
}

async function fetchQuote(request: Request, env: Env) {
  const url = new URL(request.url);
  const base = env.JUPITER_SWAP_BASE_URL || 'https://api.jup.ag/swap/v2';
  const params = new URLSearchParams({ inputMint: url.searchParams.get('inputMint') || 'So11111111111111111111111111111111111111112', outputMint: url.searchParams.get('outputMint') || 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', amount: url.searchParams.get('amount') || '1000000000' });
  const headers: Record<string, string> = { accept: 'application/json' };
  if (env.JUPITER_API_KEY) headers['x-api-key'] = env.JUPITER_API_KEY;
  const response = await fetch(`${base}/order?${params}`, { headers });
  const body = await response.json() as Record<string, unknown>;
  if (!response.ok) throw new Error(`Jupiter ${response.status}`);
  return { source: 'Jupiter Swap V2', mode: 'quote-only', observedAt: new Date().toISOString(), inputMint: params.get('inputMint'), outputMint: params.get('outputMint'), inputAmountRaw: String(body.inAmount ?? params.get('amount')), outAmountRaw: body.outAmount ?? null, otherAmountThresholdRaw: body.otherAmountThreshold ?? null, priceImpactPct: body.priceImpactPct ?? null, routePlanCount: Array.isArray(body.routePlan) ? body.routePlan.length : null, validity: 'bounded quote; not a fill' };
}

async function sha256(value: string) {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function sessionOwner(request: Request, env: Env) {
  if (!env.DB) return null;
  const authorization = request.headers.get('authorization') || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
  if (!token || token.length < 32 || token.length > 256) return null;
  const tokenHash = await sha256(token);
  const rows = await env.DB.prepare('SELECT owner_key FROM workspace_sessions WHERE token_hash = ?').bind(tokenHash).all();
  const ownerKey = (rows.results?.[0] as { owner_key?: string } | undefined)?.owner_key;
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

export default {
  async fetch(request: Request, env: Env) {
    const origin = corsOrigin(request, env);
    if (request.method === 'OPTIONS') return json(null, 204, origin);
    const url = new URL(request.url);
    if (url.pathname === '/' || url.pathname === '/v1/health') return json({ status: 'ok', product: 'keel-capital-decision-lab', backend: 'Cloudflare Workers + D1', modes: { paper: env.ENABLE_PAPER !== 'false', liveIntelligence: true, liveSpot: env.ENABLE_LIVE_SPOT === 'true', liveLp: env.ENABLE_LIVE_LP === 'true', livePerps: env.ENABLE_LIVE_PERPS === 'true' }, gates: { backendSigning: false, mainnetSend: false, userSignatureRequired: true }, generatedAt: new Date().toISOString() }, 200, origin);
    if (url.pathname === '/v1/session' && request.method === 'POST') {
      if (!env.DB) return json({ error: 'private_persistence_unavailable' }, 503, origin);
      const token = `${crypto.randomUUID()}${crypto.randomUUID()}`;
      const tokenHash = await sha256(token);
      const ownerKey = await sha256(`${tokenHash}:${crypto.randomUUID()}`);
      const now = new Date().toISOString();
      await env.DB.prepare('INSERT INTO workspace_sessions (token_hash, owner_key, created_at, last_seen_at) VALUES (?, ?, ?, ?)').bind(tokenHash, ownerKey, now, now).run();
      await env.DB.prepare("INSERT OR IGNORE INTO workspaces (id, owner_address, mode, created_at) VALUES (?, NULL, 'paper', ?)").bind(ownerKey, now).run();
      return json({ token, ownerKey, authMode: env.PRIVY_APP_ID ? 'private-paper-session-ready' : 'private-paper-session', privyConfigured: Boolean(env.PRIVY_APP_ID), expires: 'workspace-controlled' }, 201, origin);
    }
    if (url.pathname === '/v1/markets') {
      try { return json(await fetchCoinGecko(env), 200, origin); } catch (error) { return json({ source: 'CoinGecko', status: 'unavailable', message: 'No fresh observation; market-aware decisions are paused.', detail: safeError(error) }, 200, origin); }
    }
    if (url.pathname === '/v1/quotes') {
      try { return json(await fetchQuote(request, env), 200, origin); } catch (error) { return json({ source: 'Jupiter Swap V2', status: 'unavailable', message: 'No bounded quote; no paper fill is created.', detail: safeError(error) }, 200, origin); }
    }
    if (url.pathname === '/v1/experiments' && request.method === 'POST') {
      if (env.ENABLE_PAPER === 'false') return json({ error: 'paper_mode_disabled' }, 403, origin);
      const ownerKey = await sessionOwner(request, env);
      if (!ownerKey) return json({ error: 'workspace_session_required' }, 401, origin);
      if (!(await withinRateLimit(env, ownerKey, 'experiments'))) return json({ error: 'rate_limited' }, 429, origin);
      let body: Record<string, unknown>;
      try { body = await readJsonBounded(request); } catch (error) { return json({ error: safeError(error) === 'Error: payload_too_large' ? 'payload_too_large' : 'invalid_json' }, 400, origin); }
      const id = typeof body.receiptId === 'string' && body.receiptId.length >= 8 ? body.receiptId : typeof body.id === 'string' && body.id.length >= 8 ? body.id : crypto.randomUUID();
      const rawPayload = typeof body.payload === 'string' ? body.payload : JSON.stringify(body.payload ?? body);
      if (rawPayload.length > 110000) return json({ error: 'payload_too_large' }, 400, origin);
      const now = new Date().toISOString();
      try {
        await env.DB?.prepare("INSERT OR IGNORE INTO workspaces (id, owner_address, mode, created_at) VALUES (?, NULL, 'paper', ?)").bind(ownerKey, now).run();
        await env.DB?.prepare('INSERT OR IGNORE INTO receipts (id, owner_key, mode, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, ownerKey, 'paper', rawPayload, now, now).run();
        await env.DB?.prepare('INSERT OR IGNORE INTO experiments (id, workspace_id, mode, payload, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, ownerKey, 'paper', rawPayload, now).run();
      } catch (error) {
        return json({ error: 'persistence_failed', detail: safeError(error) }, 500, origin);
      }
      return json({ id, receiptId: id, mode: 'paper', persisted: Boolean(env.DB), createdAt: now, state: 'created' }, 201, origin);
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
