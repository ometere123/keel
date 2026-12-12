import { upstreamFetch } from './upstream';

export const SOL_MINT = 'So11111111111111111111111111111111111111112';
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

type JsonRecord = Record<string, any>;

const cgKey = () => process.env.COINGECKO_PRO_API_KEY || process.env.COINGECKO_API_KEY || '';
const cgPro = () => Boolean(process.env.COINGECKO_PRO_API_KEY);
const onchainBase = () => process.env.COINGECKO_ONCHAIN_BASE_URL || (cgPro() ? 'https://pro-api.coingecko.com/api/v3/onchain' : 'https://api.geckoterminal.com/api/v2');
const restBase = () => process.env.COINGECKO_BASE_URL || (cgPro() ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3');

const providerCache = new Map<string, { expiresAt: number; body: JsonRecord }>();
const providerInflight = new Map<string, Promise<JsonRecord>>();

async function jsonFetch(url: string, headers: HeadersInit = {}) {
  if (process.env.KEEL_ABLATION === 'coingecko') throw new Error('CoinGecko dependency ablated for server-side resilience test');
  const now = Date.now();
  const cached = providerCache.get(url);
  if (cached && cached.expiresAt > now) return cached.body;
  const pending = providerInflight.get(url);
  if (pending) return pending;
  const ttl = url.includes('/order?') ? 5_000 : url.includes('market_chart') ? 60_000 : url.includes('/trades') || url.includes('/liquidity_events') ? 10_000 : 30_000;
  const request = upstreamFetch(url, { headers: { accept: 'application/json', 'user-agent': 'KEEL-Capital-Decision-Lab/0.2', ...headers }, cache: 'no-store' })
    .then(async (response) => {
      const body = await response.json().catch(() => ({})) as JsonRecord;
      if (!response.ok) throw new Error(`${response.status} ${body?.status?.error_message || body?.errors?.[0]?.title || 'provider request failed'}`);
      providerCache.set(url, { expiresAt: Date.now() + ttl, body });
      return body;
    })
    .finally(() => providerInflight.delete(url));
  providerInflight.set(url, request);
  return request;
}

function cgHeaders() {
  const key = cgKey();
  if (!key) return {};
  return { [cgPro() ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key']: key };
}

export type MarketObservation = { id: string; symbol: string; name: string; priceUsd: number | null; change24h: number | null };

const knownNames: Record<string, [string, string]> = { solana: ['SOL', 'Solana'], 'usd-coin': ['USDC', 'USD Coin'], bonk: ['BONK', 'Bonk'], raydium: ['RAY', 'Raydium'], orca: ['ORCA', 'Orca'], serum: ['SRM', 'Serum'], 'jupiter-exchange-solana': ['JUP', 'Jupiter'] };

export async function fetchSimplePrices(ids: string[]) {
  const uniqueIds = [...new Set(ids.filter(Boolean))].slice(0, 30);
  const body = await jsonFetch(`${restBase()}/simple/price?ids=${encodeURIComponent(uniqueIds.join(','))}&vs_currencies=usd&include_24hr_change=true`, cgHeaders());
  return uniqueIds.map((id) => ({ id, symbol: knownNames[id]?.[0] || id.toUpperCase(), name: knownNames[id]?.[1] || id, priceUsd: body[id]?.usd ?? null, change24h: body[id]?.usd_24h_change ?? null })) as MarketObservation[];
}

export type PoolObservation = {
  id: string;
  address: string;
  name: string;
  baseSymbol: string | null;
  quoteSymbol: string | null;
  baseMint: string | null;
  quoteMint: string | null;
  basePriceUsd: number | null;
  quotePriceUsd: number | null;
  reserveUsd: number | null;
  volumeUsd24h: number | null;
  feePercent: number | null;
  priceChange24h: number | null;
  transactions24h: { buys: number; sells: number } | null;
  createdAt: string | null;
  source: string;
};

function numberOrNull(value: unknown) {
  const number = Number(value);
  return value === null || value === undefined || value === '' || !Number.isFinite(number) ? null : number;
}

export function normalisePool(row: JsonRecord): PoolObservation {
  const attrs = row?.attributes || {};
  const parts = String(attrs.name || '').split('/').map((x) => x.trim());
  return { id: String(row?.id || attrs.address || ''), address: String(attrs.address || String(row?.id || '').split('_').slice(1).join('_')), name: String(attrs.name || attrs.pool_name || 'Unknown pool'), baseSymbol: attrs.base_token_symbol || parts[0] || null, quoteSymbol: attrs.quote_token_symbol || parts[1] || null, baseMint: attrs.base_token_address || attrs.base_token_id || null, quoteMint: attrs.quote_token_address || attrs.quote_token_id || null, basePriceUsd: numberOrNull(attrs.base_token_price_usd), quotePriceUsd: numberOrNull(attrs.quote_token_price_usd), reserveUsd: numberOrNull(attrs.reserve_in_usd ?? attrs.reserve_usd), volumeUsd24h: numberOrNull(attrs.volume_usd?.h24 ?? attrs.volume_usd_24h), feePercent: numberOrNull(attrs.pool_fee_percentage), priceChange24h: numberOrNull(attrs.price_change_percentage?.h24), transactions24h: attrs.transactions?.h24 ? { buys: Number(attrs.transactions.h24.buys || 0), sells: Number(attrs.transactions.h24.sells || 0) } : null, createdAt: attrs.pool_created_at || null, source: 'CoinGecko Onchain / GeckoTerminal' };
}

export async function fetchPoolDiscovery(kind: 'pools' | 'trending_pools' | 'new_pools' = 'pools', page = 1) {
  const body = await jsonFetch(`${onchainBase()}/networks/solana/${kind}?page=${page}`, cgHeaders());
  return (Array.isArray(body.data) ? body.data : []).map(normalisePool).filter((pool) => pool.address);
}

export async function fetchTokenPools(mint: string, page = 1) {
  const body = await jsonFetch(`${onchainBase()}/networks/solana/tokens/${encodeURIComponent(mint)}/pools?page=${page}`, cgHeaders());
  return (Array.isArray(body.data) ? body.data : []).map(normalisePool).filter((pool) => pool.address);
}

export async function fetchPool(address: string) {
  const body = await jsonFetch(`${onchainBase()}/networks/solana/pools/${encodeURIComponent(address)}`, cgHeaders());
  return body.data ? normalisePool(body.data) : null;
}

export async function fetchPoolOhlcv(address: string, limit = 90) {
  const body = await jsonFetch(`${onchainBase()}/networks/solana/pools/${encodeURIComponent(address)}/ohlcv/day?aggregate=1&limit=${Math.min(365, Math.max(30, limit))}`, cgHeaders());
  const rows = body.data?.attributes?.ohlcv_list;
  return Array.isArray(rows) ? rows.map((row: unknown[]) => ({ timestamp: Number(row[0]) * 1000, open: Number(row[1]), high: Number(row[2]), low: Number(row[3]), close: Number(row[4]), volume: Number(row[5]) })).filter((row: { timestamp: number }) => Number.isFinite(row.timestamp)) : [];
}

export async function fetchPoolActivity(address: string) {
  const [trades, liquidityEvents] = await Promise.allSettled([
    jsonFetch(`${onchainBase()}/networks/solana/pools/${encodeURIComponent(address)}/trades`, cgHeaders()),
    jsonFetch(`${onchainBase()}/networks/solana/pools/${encodeURIComponent(address)}/liquidity_events`, cgHeaders()),
  ]);
  const read = (result: PromiseSettledResult<JsonRecord>) => result.status === 'fulfilled' && Array.isArray(result.value.data) ? result.value.data : [];
  return { trades: read(trades).slice(0, 100), liquidityEvents: read(liquidityEvents).slice(0, 100), availability: { trades: trades.status === 'fulfilled', liquidityEvents: liquidityEvents.status === 'fulfilled' } };
}

export type CoinGeckoCapability<T> = { status: 'observed'; observedAt: string; data: T } | { status: 'unavailable'; observedAt: string; reason: string };

async function capability<T>(load: () => Promise<T>): Promise<CoinGeckoCapability<T>> {
  const observedAt = new Date().toISOString();
  try { return { status: 'observed', observedAt, data: await load() }; } catch (error) { return { status: 'unavailable', observedAt, reason: String(error).slice(0, 180) }; }
}

/**
 * CoinGecko Onchain token metadata is intentionally returned as a capability
 * result. Missing security or holder data is not treated as a safe value.
 */
export async function fetchTokenSecurity(mint: string): Promise<CoinGeckoCapability<JsonRecord>> {
  return capability(async () => {
    const body = await jsonFetch(`${onchainBase()}/networks/solana/tokens/${encodeURIComponent(mint)}/info`, cgHeaders());
    const attrs = body.data?.attributes;
    if (!attrs || typeof attrs !== 'object') throw new Error('token security metadata unavailable');
    return { mint, trustScore: attrs.trust_score ?? null, holderCount: attrs.holders?.count ?? null, holderConcentration: attrs.holders?.distribution_percentage ?? null, mintAuthority: attrs.mint_authority ?? null, freezeAuthority: attrs.freeze_authority ?? null, honeypot: attrs.is_honeypot ?? null, raw: attrs };
  });
}

/**
 * Analyst pool discovery is optional by entitlement and endpoint availability.
 * The response remains typed as unavailable when the account cannot access it.
 */
export async function fetchPoolMegafilter(params: { minLiquidityUsd?: number; minVolumeUsd24h?: number; page?: number } = {}): Promise<CoinGeckoCapability<PoolObservation[]>> {
  return capability(async () => {
    const query = new URLSearchParams({ page: String(params.page || 1) });
    if (params.minLiquidityUsd !== undefined) query.set('min_liquidity_usd', String(params.minLiquidityUsd));
    if (params.minVolumeUsd24h !== undefined) query.set('min_volume_usd_24h', String(params.minVolumeUsd24h));
    const body = await jsonFetch(`${onchainBase()}/networks/solana/pools/megafilter?${query}`, cgHeaders());
    if (!Array.isArray(body.data)) throw new Error('CoinGecko pool megafilter unavailable');
    return body.data.map(normalisePool).filter((pool) => pool.address);
  });
}

export type DerivativesObservation = { market: string; symbol: string | null; indexId: string | null; priceUsd: number | null; indexPriceUsd: number | null; fundingRate: number | null; openInterestUsd: number | null; volume24hUsd: number | null };

export async function fetchDerivativesIntelligence(): Promise<CoinGeckoCapability<DerivativesObservation[]>> {
  return capability(async () => {
    const body = await jsonFetch(`${restBase()}/derivatives?include_tickers=unexpired`, cgHeaders());
    if (!Array.isArray(body)) throw new Error('CoinGecko derivatives unavailable');
    return body.flatMap((row: JsonRecord) => Array.isArray(row.tickers) ? row.tickers.map((ticker: JsonRecord) => ({ market: String(row.name || row.id || 'unknown'), symbol: ticker.symbol || null, indexId: ticker.index_id || null, priceUsd: numberOrNull(ticker.last), indexPriceUsd: numberOrNull(ticker.index), fundingRate: numberOrNull(ticker.funding_rate), openInterestUsd: numberOrNull(ticker.open_interest), volume24hUsd: numberOrNull(ticker.volume_24h) })) : []).slice(0, 500);
  });
}

/** Wallet history is only enabled when CoinGecko has provisioned the account-specific route. */
export async function fetchWalletHistoryCapability(wallet: string): Promise<CoinGeckoCapability<JsonRecord[]>> {
  const configuredBase = process.env.COINGECKO_WALLET_HISTORY_BASE_URL;
  if (!configuredBase) return { status: 'unavailable', observedAt: new Date().toISOString(), reason: 'wallet-history-entitlement-not-configured' };
  return capability(async () => {
    const body = await jsonFetch(`${configuredBase.replace(/\/$/, '')}/${encodeURIComponent(wallet)}`, cgHeaders());
    if (!Array.isArray(body.data)) throw new Error('CoinGecko wallet history unavailable');
    return body.data;
  });
}

export async function fetchHistoricalSeries(id: string, days = 365) {
  const body = await jsonFetch(`${restBase()}/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=${Math.min(3650, Math.max(30, days))}&interval=daily`, cgHeaders());
  return Array.isArray(body.prices) ? body.prices.map((row: unknown[]) => ({ timestamp: Number(row[0]), priceUsd: Number(row[1]) })).filter((row: { timestamp: number; priceUsd: number }) => Number.isFinite(row.timestamp) && Number.isFinite(row.priceUsd) && row.priceUsd > 0) : [];
}

export async function fetchTokenPrice(mint: string) {
  if (mint === SOL_MINT) return (await fetchSimplePrices(['solana']))[0]?.priceUsd ?? null;
  if (mint === USDC_MINT) return 1;
  try {
    const body = await jsonFetch(`${onchainBase()}/networks/solana/tokens/${encodeURIComponent(mint)}`, cgHeaders());
    const values = body.data?.attributes?.token_prices || {};
    const value = Number(values[mint]);
    return Number.isFinite(value) ? value : null;
  } catch { return null; }
}

export async function fetchJupiterQuote(inputMint: string, outputMint: string, amountRaw: string) {
  const base = process.env.JUPITER_SWAP_BASE_URL || 'https://api.jup.ag/swap/v2';
  const body = await jsonFetch(`${base}/order?inputMint=${encodeURIComponent(inputMint)}&outputMint=${encodeURIComponent(outputMint)}&amount=${encodeURIComponent(amountRaw)}`, process.env.JUPITER_API_KEY ? { 'x-api-key': process.env.JUPITER_API_KEY } : {});
  return { source: 'Jupiter Swap V2', mode: 'quote-only', observedAt: new Date().toISOString(), inputMint, outputMint, inputAmountRaw: String(body.inAmount ?? amountRaw), outAmountRaw: String(body.outAmount ?? ''), otherAmountThresholdRaw: String(body.otherAmountThreshold ?? ''), priceImpactPct: body.priceImpactPct == null ? null : Number(body.priceImpactPct), routePlanCount: Array.isArray(body.routePlan) ? body.routePlan.length : 0, routePlan: Array.isArray(body.routePlan) ? body.routePlan.map((row: JsonRecord) => ({ label: row.swapInfo?.label || null, feeMint: row.swapInfo?.feeMint || null, feeAmountRaw: row.swapInfo?.feeAmount || null })) : [], validity: 'bounded quote; not a fill' };
}

export function rawUnitsForUsd(amountUsd: number, priceUsd: number, decimals: number) {
  if (!Number.isFinite(amountUsd) || !Number.isFinite(priceUsd) || priceUsd <= 0) throw new Error('cannot derive raw amount without a positive observed price');
  return BigInt(Math.max(1, Math.floor(amountUsd / priceUsd * 10 ** decimals))).toString();
}

export function choosePool(pools: PoolObservation[], requestedAddress?: string | null, options: { minReserveUsd?: number; preferStable?: boolean } = {}) {
  const requested = requestedAddress ? pools.find((pool) => pool.address === requestedAddress) : null;
  if (requested) return requested;
  const minReserveUsd = options.minReserveUsd ?? 1000;
  const eligible = [...pools].filter((pool) => pool.reserveUsd !== null && pool.reserveUsd >= minReserveUsd && (pool.baseSymbol === 'SOL' || pool.quoteSymbol === 'SOL'));
  const stable = eligible.filter((pool) => /USDC|USDT|USD\b/i.test(pool.name));
  const candidates = options.preferStable === false ? eligible : (stable.length ? stable : eligible);
  return candidates.sort((a, b) => ((b.volumeUsd24h || 0) + (b.reserveUsd || 0) * 0.02) - ((a.volumeUsd24h || 0) + (a.reserveUsd || 0) * 0.02))[0] || pools.filter((pool) => pool.reserveUsd !== null && pool.reserveUsd >= minReserveUsd)[0] || null;
}
