import { NextResponse } from 'next/server';
import { fetchDerivativesIntelligence, fetchPoolActivity, fetchPoolDiscovery, fetchPoolMegafilter, fetchPoolOhlcv, fetchSimplePrices, fetchTokenPools, fetchTokenSecurity, fetchWalletHistoryCapability, choosePool, SOL_MINT, USDC_MINT, type PoolObservation } from '../../../lib/intelligence';

export const dynamic = 'force-dynamic';

const DEFAULT_IDS = ['solana', 'usd-coin', 'bonk', 'raydium', 'orca', 'jupiter-exchange-solana'];

export async function GET(request: Request) {
  const url = new URL(request.url);
  const ids = (url.searchParams.get('ids') || DEFAULT_IDS.join(',')).split(',').filter(Boolean).slice(0, 20);
  const includePools = url.searchParams.get('includePools') !== 'false';
  const includeHistory = url.searchParams.get('includeHistory') !== 'false';
  const wallet = url.searchParams.get('wallet');
  const observedAt = new Date().toISOString();

  try {
    const assets = await fetchSimplePrices(ids);
    let pools: Awaited<ReturnType<typeof fetchPoolDiscovery>> = [];
    let selectedPool: PoolObservation | null = null;
    let selectedPoolOhlcv: Awaited<ReturnType<typeof fetchPoolOhlcv>> = [];
    let selectedPoolActivity: Awaited<ReturnType<typeof fetchPoolActivity>> | null = null;
    let mintKeyedPools: Record<string, PoolObservation[]> = {};
    if (includePools) {
      pools = await fetchPoolDiscovery('pools');
      selectedPool = choosePool(pools, url.searchParams.get('pool'));
      if (selectedPool && includeHistory) {
        [selectedPoolOhlcv, selectedPoolActivity] = await Promise.all([fetchPoolOhlcv(selectedPool.address, 90).catch(() => []), fetchPoolActivity(selectedPool.address).catch(() => null)]);
      }
      const mintResults = await Promise.all([SOL_MINT, USDC_MINT].map(async (mint) => [mint, await fetchTokenPools(mint).catch(() => [])] as const));
      mintKeyedPools = Object.fromEntries(mintResults);
    }
    const securityMints = [...new Set([selectedPool?.baseMint, selectedPool?.quoteMint].filter((mint): mint is string => Boolean(mint)))].slice(0, 2);
    const [megafilter, derivatives, walletHistory, ...security] = await Promise.all([fetchPoolMegafilter({ minLiquidityUsd: 1000, minVolumeUsd24h: 100 }).catch((error) => ({ status: 'unavailable' as const, observedAt: new Date().toISOString(), reason: String(error).slice(0, 180) })), fetchDerivativesIntelligence(), wallet ? fetchWalletHistoryCapability(wallet) : Promise.resolve({ status: 'unavailable' as const, observedAt: new Date().toISOString(), reason: 'wallet-not-requested' }), ...securityMints.map((mint) => fetchTokenSecurity(mint))]);
    return NextResponse.json({ source: 'CoinGecko', mode: 'live', observedAt, receivedAt: new Date().toISOString(), network: 'solana', assets, attribution: 'Market observations provided by CoinGecko', freshnessSeconds: 0, coverage: { endpoint: 'simple/price + Onchain/GeckoTerminal', ids, poolDiscovery: includePools, mintKeyedDiscovery: Object.keys(mintKeyedPools).length > 0, historicalOhlcv: includeHistory, liquidityEvents: Boolean(selectedPoolActivity?.availability.liquidityEvents), analystMegafilter: megafilter.status === 'observed', tokenSecurity: security.some((item) => item.status === 'observed'), derivatives: derivatives.status === 'observed', walletHistory: walletHistory.status === 'observed' }, capabilities: { megafilter, derivatives, walletHistory, tokenSecurity: Object.fromEntries(securityMints.map((mint, index) => [mint, security[index]])) }, pools: pools.slice(0, 12), analystPools: megafilter.status === 'observed' ? megafilter.data.slice(0, 20) : [], mintKeyedPools, selectedPool, selectedPoolOhlcv, selectedPoolActivity, validity: 'observations only; no execution implied' });
  } catch (error) {
    return NextResponse.json({ source: 'CoinGecko', mode: 'degraded', observedAt, receivedAt: new Date().toISOString(), network: 'solana', assets: [], pools: [], selectedPool: null, selectedPoolOhlcv: [], error: 'CoinGecko observation unavailable; decisions requiring a fresh market mark are paused.', errorDetail: process.env.NODE_ENV === 'development' ? String(error) : undefined }, { status: 200 });
  }
}
