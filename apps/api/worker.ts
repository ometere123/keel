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
  const normalisePool = (row: { id?: string; attributes?: Record<string, any> }) => { const a = row.attributes || {}; const parts = String(a.name || '').split('/').map((x) => x.trim()); return { id: row.id || a.address || '', address: a.address || String(row.id || '').split('_').slice(1).join('_'), name: a.name || a.pool_name || 'Unknown pool', baseSymbol: a.base_token_symbol || parts[0] || null, quoteSymbol: a.quote_token_symbol || parts[1] || null, basePriceUsd: Number.isFinite(Number(a.base_token_price_usd)) ? Number(a.base_token_price_usd) : null, quotePriceUsd: Number.isFinite(Number(a.quote_token_price_usd)) ? Number(a.quote_token_price_usd) : null, reserveUsd: Number.isFinite(Number(a.reserve_in_usd)) ? Number(a.reserve_in_usd) : null, volumeUsd24h: Number.isFinite(Number(a.volume_usd?.h24)) ? Number(a.volume_usd.h24) : null, feePercent: Number.isFinite(Number(a.pool_fee_percentage)) ? Number(a.pool_fee_percentage) : null, priceChange24h: Number.isFinite(Number(a.price_change_percentage?.h24)) ? Number(a.price_change_percentage.h24) : null, transactions24h: a.transactions?.h24 || null, createdAt: a.pool_created_at || null, source: 'CoinGecko Onchain / GeckoTerminal' }; };
  const pools = (poolsBody.data || []).map(normalisePool).filter((pool) => pool.address);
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
  return { source: 'CoinGecko', mode: 'live', network: 'solana', observedAt: new Date().toISOString(), assets: Object.entries(body).map(([id, value]) => ({ id, symbol: names[id]?.[0] || id.toUpperCase(), name: names[id]?.[1] || id, priceUsd: value.usd ?? null, change24h: value.usd_24h_change ?? null })), attribution: 'Market observations provided by CoinGecko', coverage: { endpoint: 'simple/price + Onchain/GeckoTerminal', historicalOhlcv: true, liquidityEvents: Boolean(selectedPoolActivity && (selectedPoolActivity as { availability?: { liquidityEvents?: boolean } }).availability?.liquidityEvents) }, pools: pools.slice(0, 12), selectedPool, selectedPoolOhlcv, selectedPoolActivity, validity: 'observation only; no execution implied' };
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

export default {
  async fetch(request: Request, env: Env) {
    const origin = corsOrigin(request, env);
    if (request.method === 'OPTIONS') return json(null, 204, origin);
    const url = new URL(request.url);
    if (url.pathname === '/' || url.pathname === '/v1/health') return json({ status: 'ok', product: 'keel-capital-decision-lab', backend: 'Cloudflare Workers + D1', modes: { paper: env.ENABLE_PAPER !== 'false', liveIntelligence: true, liveSpot: env.ENABLE_LIVE_SPOT === 'true', liveLp: env.ENABLE_LIVE_LP === 'true', livePerps: env.ENABLE_LIVE_PERPS === 'true' }, gates: { backendSigning: false, mainnetSend: false, userSignatureRequired: true }, generatedAt: new Date().toISOString() }, 200, origin);
    if (url.pathname === '/v1/markets') {
      try { return json(await fetchCoinGecko(env), 200, origin); } catch (error) { return json({ source: 'CoinGecko', status: 'unavailable', message: 'No fresh observation; market-aware decisions are paused.', detail: safeError(error) }, 200, origin); }
    }
    if (url.pathname === '/v1/quotes') {
      try { return json(await fetchQuote(request, env), 200, origin); } catch (error) { return json({ source: 'Jupiter Swap V2', status: 'unavailable', message: 'No bounded quote; no paper fill is created.', detail: safeError(error) }, 200, origin); }
    }
    if (url.pathname === '/v1/experiments' && request.method === 'POST') {
      if (env.ENABLE_PAPER === 'false') return json({ error: 'paper_mode_disabled' }, 403, origin);
      const body = await request.json() as { id?: string; payload?: string };
      const id = body.id || crypto.randomUUID();
      if (env.DB) {
        await env.DB.prepare('INSERT OR IGNORE INTO experiments (id, mode, payload, created_at) VALUES (?, ?, ?, ?)').bind(id, 'paper', JSON.stringify(body), new Date().toISOString()).run();
      }
      return json({ id, mode: 'paper', persisted: Boolean(env.DB), createdAt: new Date().toISOString(), state: 'created' }, 201, origin);
    }
    if (url.pathname === '/v1/activity') {
      if (!env.DB) return json({ entries: [], persisted: false }, 200, origin);
      const rows = await env.DB.prepare('SELECT id, mode, payload, created_at FROM experiments ORDER BY created_at DESC LIMIT 50').all();
      return json({ entries: rows.results || [], persisted: true }, 200, origin);
    }
    return json({ error: 'not_found' }, 404, origin);
  },
};
