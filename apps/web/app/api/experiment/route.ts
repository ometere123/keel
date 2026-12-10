import { createPaperRun } from '../../../../../packages/engine/src/index';
import { NextResponse } from 'next/server';
import { fetchJupiterQuote, fetchPoolActivity, fetchPoolDiscovery, fetchPoolOhlcv, fetchSimplePrices, choosePool, rawUnitsForUsd } from '../../../lib/intelligence';

export const dynamic = 'force-dynamic';
export const maxDuration = 45;

function quoteCostUsd(quote: Awaited<ReturnType<typeof fetchJupiterQuote>>, notionalUsd: number, solPriceUsd: number) {
  const impactValue = quote.priceImpactPct === null || quote.priceImpactPct === undefined ? null : Math.max(0, Number(quote.priceImpactPct)) / 100 * notionalUsd;
  let routeValue = 0; let routeFeesKnown = true;
  for (const fee of quote.routePlan) {
    if (!fee.feeAmountRaw || !fee.feeMint) { routeFeesKnown = false; continue; }
    if (fee.feeMint === 'So11111111111111111111111111111111111111112') routeValue += Number(fee.feeAmountRaw) / 1e9 * solPriceUsd;
    else if (fee.feeMint === 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v') routeValue += Number(fee.feeAmountRaw) / 1e6;
    else routeFeesKnown = false;
  }
  const known = impactValue !== null && routeFeesKnown;
  return { totalUsd: known ? impactValue + routeValue : null, status: known ? 'observed' as const : 'unknown' as const, impactUsd: impactValue, routeFeesUsd: routeFeesKnown ? routeValue : null };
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
    const pools = await fetchPoolDiscovery('pools');
    const pool = choosePool(pools, body.poolAddress);
    const [ohlcv, activity] = pool ? await Promise.all([fetchPoolOhlcv(pool.address, 30).catch(() => []), fetchPoolActivity(pool.address).catch(() => null)]) : [[], null];
    const reserveSufficient = pool?.reserveUsd !== null && pool?.reserveUsd !== undefined && pool.reserveUsd >= amountUsd;
    const observedAt = new Date().toISOString();
    const observationStreamId = `stream_${Date.now().toString(36)}`;
    const cost = quoteCostUsd(quote, amountUsd, sol.priceUsd);
    const policies = [
      { id: 'immediate', name: 'Immediate', status: quote.outAmountRaw ? 'quote-observed-no-fill' : 'no-trade-quote-unavailable', requestedRaw: inputAmountRaw, filledRaw: '0', inventoryStartRaw: inputAmountRaw, inventoryEndRaw: inputAmountRaw, costUsd: cost.totalUsd, costStatus: cost.status, rejectionReason: quote.outAmountRaw ? 'Paper experiment records a quote, not a fill.' : 'No executable quote was observed.', observationAt: observedAt },
      { id: 'scheduled', name: 'Scheduled', status: quote.outAmountRaw ? 'scheduled-observation-not-executed' : 'no-trade-quote-unavailable', requestedRaw: inputAmountRaw, filledRaw: '0', inventoryStartRaw: inputAmountRaw, inventoryEndRaw: inputAmountRaw, costUsd: cost.totalUsd, costStatus: cost.status, rejectionReason: 'No later timestamped observation was supplied; three reads are not a scheduled execution.', observationAt: observedAt },
      { id: 'liquidity-aware', name: 'Liquidity-aware', status: !reserveSufficient ? 'no-trade-reserve-below-notional' : quote.outAmountRaw ? 'liquidity-gate-passed-no-fill' : 'no-trade-quote-unavailable', requestedRaw: inputAmountRaw, filledRaw: '0', inventoryStartRaw: inputAmountRaw, inventoryEndRaw: inputAmountRaw, costUsd: reserveSufficient ? cost.totalUsd : null, costStatus: reserveSufficient ? cost.status : 'unknown' as const, rejectionReason: !reserveSufficient ? 'Observed CoinGecko pool reserve was below the requested paper notional.' : 'Liquidity gate passed; no fill is claimed in paper mode.', observationAt: observedAt },
    ];
    const run = createPaperRun({ amountUsd, observedAt, quote: { inputMint: quote.inputMint, outputMint: quote.outputMint, outAmount: quote.outAmountRaw, priceImpactPct: quote.priceImpactPct == null ? null : String(quote.priceImpactPct) }, policies });
    const receiptId = `receipt_${run.id.slice(6)}`;
    return NextResponse.json({ ...run, receiptId, observationStreamId, observed: { coingecko: { source: 'CoinGecko', solPriceUsd: sol.priceUsd, observedAt, pool, ohlcv: ohlcv.slice(-30), activity: activity ? { tradeCount: activity.trades.length, liquidityEventCount: activity.liquidityEvents.length, availability: activity.availability } : null }, jupiter: { quote, cost, reserveSufficient } }, assumptions: { policyStream: 'identical-observation-stream', fills: 'none-claimed', completion: 'filledRaw / requestedRaw', priceImpactUnit: 'percent', costStatus: cost.status }, persisted: false, persistenceNote: 'The browser keeps an append-only copy; the configured Worker/D1 endpoint can persist the same experiment payload.' });
  } catch {
    return NextResponse.json({ error: 'Paper run could not be created.' }, { status: 400 });
  }
}
