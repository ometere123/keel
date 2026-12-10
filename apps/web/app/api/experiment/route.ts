import { createPaperRun } from '../../../../../packages/engine/src/index';
import { NextResponse } from 'next/server';
import { fetchJupiterQuote, fetchPoolActivity, fetchPoolDiscovery, fetchPoolOhlcv, fetchSimplePrices, choosePool, rawUnitsForUsd } from '../../../lib/intelligence';

export const dynamic = 'force-dynamic';
export const maxDuration = 45;

function quoteCostUsd(quote: Awaited<ReturnType<typeof fetchJupiterQuote>>, notionalUsd: number, solPriceUsd: number) {
  const impactCost = Math.max(0, Number(quote.priceImpactPct || 0)) / 100 * notionalUsd;
  const routeCost = quote.routePlan.reduce((sum, fee) => {
    if (!fee.feeAmountRaw) return sum;
    if (fee.feeMint === 'So11111111111111111111111111111111111111112') return sum + Number(fee.feeAmountRaw) / 1e9 * solPriceUsd;
    if (fee.feeMint === 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v') return sum + Number(fee.feeAmountRaw) / 1e6;
    return sum;
  }, 0);
  return impactCost + routeCost;
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as { amountUsd?: number | string; poolAddress?: string; quote?: { inputMint?: string; outputMint?: string; inputAmountRaw?: string } };
    const amountUsd = Number(body.amountUsd);
    if (!Number.isFinite(amountUsd) || amountUsd <= 0) throw new Error('amountUsd must be positive');
    const [sol] = await fetchSimplePrices(['solana']);
    if (!sol?.priceUsd) throw new Error('CoinGecko SOL price unavailable');
    const inputAmountRaw = body.quote?.inputAmountRaw || rawUnitsForUsd(amountUsd, sol.priceUsd, 9);
    const quote = await fetchJupiterQuote(body.quote?.inputMint || 'So11111111111111111111111111111111111111112', body.quote?.outputMint || 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', inputAmountRaw);
    const scheduledQuote = await fetchJupiterQuote(quote.inputMint, quote.outputMint, inputAmountRaw);
    const liquidityQuote = await fetchJupiterQuote(quote.inputMint, quote.outputMint, inputAmountRaw);
    const pools = await fetchPoolDiscovery('pools');
    const pool = choosePool(pools, body.poolAddress);
    const [ohlcv, activity] = pool ? await Promise.all([fetchPoolOhlcv(pool.address, 30).catch(() => []), fetchPoolActivity(pool.address).catch(() => null)]) : [[], null];
    const reserveSufficient = pool?.reserveUsd !== null && pool?.reserveUsd !== undefined && pool.reserveUsd >= amountUsd;
    const run = createPaperRun({ amountUsd, quote: { inputMint: quote.inputMint, outputMint: quote.outputMint, outAmount: quote.outAmountRaw, priceImpactPct: quote.priceImpactPct == null ? null : String(quote.priceImpactPct) }, executionCostsUsd: { immediate: quoteCostUsd(quote, amountUsd, sol.priceUsd), scheduled: quoteCostUsd(scheduledQuote, amountUsd, sol.priceUsd), liquidityAware: reserveSufficient ? quoteCostUsd(liquidityQuote, amountUsd, sol.priceUsd) : 0 }, statuses: { immediate: quote.outAmountRaw ? 'quote-observed' : 'no-trade', scheduled: scheduledQuote.outAmountRaw ? 'forward-observed' : 'no-trade', liquidityAware: reserveSufficient ? 'liquidity-gate-passed' : 'no-trade-reserve-below-notional' } });
    return NextResponse.json({ ...run, observed: { coingecko: { source: 'CoinGecko', solPriceUsd: sol.priceUsd, observedAt: new Date().toISOString(), pool, ohlcv: ohlcv.slice(-30), activity: activity ? { tradeCount: activity.trades.length, liquidityEventCount: activity.liquidityEvents.length, availability: activity.availability } : null }, jupiter: { immediate: quote, scheduled: scheduledQuote, liquidityAware: liquidityQuote, costsUsd: { immediate: quoteCostUsd(quote, amountUsd, sol.priceUsd), scheduled: quoteCostUsd(scheduledQuote, amountUsd, sol.priceUsd), liquidityAware: reserveSufficient ? quoteCostUsd(liquidityQuote, amountUsd, sol.priceUsd) : 0 }, reserveSufficient } }, persisted: false, persistenceNote: 'The browser keeps an append-only copy; the configured Worker/D1 endpoint can persist the same experiment payload.' });
  } catch {
    return NextResponse.json({ error: 'Paper run could not be created.' }, { status: 400 });
  }
}
