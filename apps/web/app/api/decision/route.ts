import { NextResponse } from 'next/server';
import { decimalToScaled, evaluateDecision, executionCostUsdE12, fitOutOfSampleProxyHedge, hedgeLiquidationStress, poolFeeCapacityUsdE12 } from '../../../../../packages/engine/src/index';
import { choosePool, fetchHistoricalSeries, fetchJupiterQuote, fetchPoolActivity, fetchPoolDiscovery, fetchPoolOhlcv, fetchSimplePrices, rawUnitsForUsd } from '../../../lib/intelligence';
import { readOrcaPositions } from '../../../lib/orca';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type Body = { horizonDays?: number; objective?: string; sourceMode?: string; startingEquityUsd?: number | string; tradeNotionalUsd?: number | string; lpCapitalUsd?: number | string; address?: string; currentPool?: string };

function requiredMoney(value: unknown, name: string) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) throw new Error(`${name} must be a positive user-supplied amount`);
  return number;
}

function historicalDrawdown(closes: number[]) {
  let value = 1; let peak = 1; let drawdown = 0;
  for (const close of closes) { if (!(close > 0)) continue; value = close; peak = Math.max(peak, value); drawdown = Math.min(drawdown, value / peak - 1); }
  return Math.abs(drawdown);
}

function alignedHedgeSeries(asset: Array<{ timestamp: number; priceUsd: number }>, proxy: Array<{ timestamp: number; priceUsd: number }>) {
  const day = (timestamp: number) => Math.floor(timestamp / 86400000);
  const assetByDay = new Map(asset.map((row) => [day(row.timestamp), row.priceUsd]));
  const proxyByDay = new Map(proxy.map((row) => [day(row.timestamp), row.priceUsd]));
  return [...assetByDay.keys()].filter((key) => proxyByDay.has(key)).sort().map((key) => ({ timestamp: key * 86400000, assetUsd: assetByDay.get(key) as number, proxyUsd: proxyByDay.get(key) as number }));
}

function routeFeesUsd(quote: Awaited<ReturnType<typeof fetchJupiterQuote>>, solPrice: number) {
  let total = 0; let unknown = false;
  for (const fee of quote.routePlan) {
    if (!fee.feeAmountRaw || !fee.feeMint) { unknown = true; continue; }
    if (fee.feeMint === 'So11111111111111111111111111111111111111112') total += Number(fee.feeAmountRaw) / 1e9 * solPrice;
    else if (fee.feeMint === 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v') total += Number(fee.feeAmountRaw) / 1e6;
    else unknown = true;
  }
  return unknown ? null : total;
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as Body;
    const startingEquityUsd = requiredMoney(body.startingEquityUsd, 'startingEquityUsd');
    const tradeNotionalUsd = requiredMoney(body.tradeNotionalUsd, 'tradeNotionalUsd');
    const requestedLpCapitalUsd = requiredMoney(body.lpCapitalUsd, 'lpCapitalUsd');
    const horizonDays = Math.min(30, Math.max(1, Math.round(Number(body.horizonDays || 5))));
    const pricesPromise = fetchSimplePrices(['solana', 'usd-coin', 'bonk', 'raydium', 'orca']);
    const poolsPromise = fetchPoolDiscovery('pools');
    const solSeriesPromise = fetchHistoricalSeries('solana', 365);
    const hedgeSeriesPromise = Promise.allSettled(['bonk', 'raydium', 'orca'].map(async (id) => ({ id, series: await fetchHistoricalSeries(id, 365) })));
    const positionPromise = body.address ? readOrcaPositions(body.address).catch((error) => ({ status: 'blocked' as const, reason: String(error).slice(0, 180), positions: [] })) : Promise.resolve(null);
    const [prices, pools, solSeries, hedgeSeriesSettled, positionState] = await Promise.all([pricesPromise, poolsPromise, solSeriesPromise, hedgeSeriesPromise, positionPromise]);
    const solPrice = prices.find((asset) => asset.id === 'solana')?.priceUsd;
    if (!solPrice) throw new Error('CoinGecko returned no current SOL price');
    const minimumPoolReserve = requestedLpCapitalUsd * 1.05;
    const currentPool = choosePool(pools, body.currentPool, { minReserveUsd: minimumPoolReserve, preferStable: true });
    const candidatePool = choosePool(pools.filter((pool) => pool.address !== currentPool?.address), null, { minReserveUsd: minimumPoolReserve, preferStable: false });
    if (!currentPool || !candidatePool) throw new Error('CoinGecko returned fewer than two usable Solana pools');
    const detailed = await Promise.all([fetchPoolOhlcv(currentPool.address, 90).catch(() => []), fetchPoolActivity(currentPool.address).catch(() => null), fetchPoolOhlcv(candidatePool.address, 90).catch(() => [])]);
    const [currentOhlcv, currentActivity, candidateOhlcv] = detailed;
    const actualPosition = positionState?.status === 'ok' && positionState.positions[0]?.positionValueUsd !== null ? positionState.positions[0] : null;
    const lpCapitalUsd = actualPosition?.positionValueUsd ?? requestedLpCapitalUsd;
    const currentShare = currentPool.reserveUsd && currentPool.reserveUsd > 0 ? Math.min(1, lpCapitalUsd / currentPool.reserveUsd) : 0;
    const candidateShare = candidatePool.reserveUsd && candidatePool.reserveUsd > 0 ? Math.min(1, lpCapitalUsd / candidatePool.reserveUsd) : 0;
    const currentFeeCapacityE12 = poolFeeCapacityUsdE12(currentPool);
    const candidateFeeCapacityE12 = poolFeeCapacityUsdE12(candidatePool);
    const currentFeePerDayUsd = currentFeeCapacityE12 === null ? 0 : Number(currentFeeCapacityE12) / 1e12 * currentShare;
    const candidateFeePerDayUsd = candidateFeeCapacityE12 === null ? 0 : Number(candidateFeeCapacityE12) / 1e12 * candidateShare;
    const feeDeltaPerDayUsd = candidateFeePerDayUsd - currentFeePerDayUsd;
    const quote = await fetchJupiterQuote('So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', rawUnitsForUsd(tradeNotionalUsd, solPrice, 9));
    const priceImpactPct = quote.priceImpactPct === null || quote.priceImpactPct === undefined ? null : Math.max(0, Number(quote.priceImpactPct));
    const routeFeeUsd = routeFeesUsd(quote, solPrice);
    const executionCostE12 = executionCostUsdE12({ notionalUsd: tradeNotionalUsd, priceImpactPct, routeFeeUsd });
    const executionCostUsd = Number(executionCostE12) / 1e12;
    const hedgeAnalyses = hedgeSeriesSettled.flatMap((result) => {
      if (result.status !== 'fulfilled') return [];
      const aligned = alignedHedgeSeries(result.value.series, solSeries);
      if (aligned.length < 30) return [];
      return [{ id: result.value.id, result: fitOutOfSampleProxyHedge(aligned, { trainFraction: 0.7, roundTripFeeBps: 20, annualFundingRates: [-0.08, 0, 0.08, 0.2] }) }];
    });
    const selectedHedge = [...hedgeAnalyses].filter((candidate) => candidate.result.validation?.candidateEligible).sort((a, b) => (b.result.validation?.drawdownReduction || 0) - (a.result.validation?.drawdownReduction || 0))[0] || null;
    const hedgeCostUsd = selectedHedge ? tradeNotionalUsd * selectedHedge.result.costModel.roundTripFeeBps / 10000 : 0;
    const hedgeOffsetUsd = selectedHedge ? Math.max(0, selectedHedge.result.unseenTest.drawdownReduction) * lpCapitalUsd : 0;
    const liquidationScenarios = selectedHedge ? [-0.08, 0, 0.08, 0.2].flatMap((annualFundingRate) => [5, 10, 20].map((leverage) => hedgeLiquidationStress({ rows: selectedHedge.result.testReturns, beta: selectedHedge.result.trainOnlyFit.beta, leverage, annualFundingRate }))) : [];
    const currentRiskUsd = historicalDrawdown(currentOhlcv.map((row) => row.close)) * lpCapitalUsd;
    const candidateRiskUsd = historicalDrawdown(candidateOhlcv.map((row) => row.close)) * lpCapitalUsd;
    const reduceFraction = Math.min(1, tradeNotionalUsd / Math.max(lpCapitalUsd, tradeNotionalUsd));
    const hedgeRiskUsd = selectedHedge ? Math.max(0, selectedHedge.result.unseenTest.hedgedMaxDrawdown) * lpCapitalUsd : currentRiskUsd;
    const feeDataStatus = currentPool.feePercent !== null && candidatePool.feePercent !== null ? 'observed' : 'not-published-by-selected-pools';
    const objective = ['risk-adjusted-capital', 'fee-income', 'liquidity-release', 'risk-reduction'].includes(body.objective || '') ? body.objective as 'risk-adjusted-capital' | 'fee-income' | 'liquidity-release' | 'risk-reduction' : 'risk-adjusted-capital';
    const result = evaluateDecision({ objective, startingEquityUsdE12: decimalToScaled(startingEquityUsd).toString(), migrationCostUsdE12: executionCostE12.toString(), dailyFeeDeltaUsdE12: decimalToScaled(feeDeltaPerDayUsd).toString(), hedgeCostUsdE12: decimalToScaled(hedgeCostUsd).toString(), hedgeDownsideOffsetUsdE12: '0', horizonDays, stayCostUsdE12: '0', withdrawCostUsdE12: executionCostE12.toString(), reduceCostUsdE12: executionCostE12.toString(), riskByAlternativeUsdE12: { stay: decimalToScaled(currentRiskUsd).toString(), withdraw: '0', migrate: decimalToScaled(candidateRiskUsd).toString(), reduce: decimalToScaled(currentRiskUsd * (1 - reduceFraction)).toString(), 'stay-hedge': decimalToScaled(hedgeRiskUsd).toString(), 'migrate-hedge': decimalToScaled(Math.min(candidateRiskUsd, hedgeRiskUsd)).toString() }, riskReductionByAlternativeUsdE12: { 'stay-hedge': decimalToScaled(hedgeOffsetUsd).toString(), 'migrate-hedge': decimalToScaled(Math.min(candidateRiskUsd, hedgeOffsetUsd)).toString() }, expectedBenefitByAlternativeUsdE12: { migrate: decimalToScaled(feeDeltaPerDayUsd * horizonDays).toString(), 'migrate-hedge': decimalToScaled(feeDeltaPerDayUsd * horizonDays).toString() } });
    if (feeDataStatus !== 'observed') {
      for (const alternative of result.alternatives) {
        if (alternative.id === 'migrate' || alternative.id === 'migrate-hedge') alternative.feasibility = 'pool-fee-data-gated';
      }
    }
    return NextResponse.json({ id: `decision_${Date.now().toString(36)}`, mode: 'live-intelligence', objective, createdAt: new Date().toISOString(), result, inputs: { startingEquityUsd, tradeNotionalUsd, lpCapitalUsd, horizonDays, address: body.address || null, currentPool: currentPool.address, candidatePool: candidatePool.address, currentShare, candidateShare, currentFeePerDayUsd, candidateFeePerDayUsd, feeDeltaPerDayUsd, feeDataStatus, executionCostUsd, hedgeCostUsd, hedgeDownsideOffsetUsd: hedgeOffsetUsd, quote }, evidence: { marketSource: 'CoinGecko Pro REST + Onchain/GeckoTerminal', accounting: 'feasibility-derived integer ledger with raw-unit conservation', selectedPool: currentPool, candidatePool, currentPoolOhlcv: currentOhlcv.slice(-30), currentPoolActivity: currentActivity, hedge: { selectedAsset: selectedHedge?.id || null, analyses: hedgeAnalyses, liquidationScenarios, fundingStatus: 'historical sensitivity only; live venue funding not claimed; hedge selection used validation only' }, orca: positionState || { status: 'paper-input', note: 'No owner address supplied; LP capital is an explicit paper input.' }, quoteValidity: quote.validity, costStatus: { priceImpact: priceImpactPct === null ? 'unknown' : 'observed-percent', routeFees: routeFeeUsd === null ? 'unknown' : 'observed' }, limitations: ['Pool fee capacity is gross pool volume × observed fee percentage scaled by explicit paper LP share; it is not a promise of personal fee income.', feeDataStatus === 'observed' ? 'Selected pool fee percentages were published by CoinGecko for this observation.' : 'Selected pool fee percentages were not published by CoinGecko for this observation; migration benefits are data-gated rather than treated as zero-cost or guaranteed.', 'Jupiter order data is an executable quote observation, not a fill.', 'Hedge funding and liquidation are sensitivity inputs until a live venue-specific risk feed is proven.', 'Avoided downside is reported as modeled risk reduction and is never added to realized or expected return.'] } });
  } catch (error) {
    return NextResponse.json({ error: 'Decision requires fresh CoinGecko observations, two explicit paper capital inputs, and a bounded Jupiter quote.', detail: process.env.NODE_ENV === 'development' ? String(error) : undefined }, { status: 400 });
  }
}
