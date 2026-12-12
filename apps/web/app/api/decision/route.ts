import { NextResponse } from 'next/server';
import { decimalToScaled, evaluateCapitalFrontier, evaluateDecision, executionCostDetailedUsdE12, fitOutOfSampleProxyHedge, hedgeLiquidationStress, poolFeeCapacityUsdE12 } from '../../../../../packages/engine/src/index';
import { choosePool, fetchDerivativesIntelligence, fetchHistoricalSeries, fetchJupiterQuote, fetchPoolActivity, fetchPoolDiscovery, fetchPoolOhlcv, fetchSimplePrices, fetchTokenSecurity, rawUnitsForUsd } from '../../../lib/intelligence';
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
  const valid = closes.filter((close) => Number.isFinite(close) && close > 0);
  if (valid.length < 2) return null;
  let value = valid[0]; let peak = value; let drawdown = 0;
  for (const close of valid.slice(1)) { value = close; peak = Math.max(peak, value); drawdown = Math.min(drawdown, value / peak - 1); }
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
    const derivativesPromise = fetchDerivativesIntelligence();
    const positionPromise = body.address ? readOrcaPositions(body.address).catch((error) => ({ status: 'blocked' as const, reason: String(error).slice(0, 180), positions: [] })) : Promise.resolve(null);
    const [prices, pools, solSeries, hedgeSeriesSettled, positionState, derivatives] = await Promise.all([pricesPromise, poolsPromise, solSeriesPromise, hedgeSeriesPromise, positionPromise, derivativesPromise]);
    const solPrice = prices.find((asset) => asset.id === 'solana')?.priceUsd;
    if (!solPrice) throw new Error('CoinGecko returned no current SOL price');
    const minimumPoolReserve = requestedLpCapitalUsd * 1.05;
    const currentPool = choosePool(pools, body.currentPool, { minReserveUsd: minimumPoolReserve, preferStable: true });
    const candidatePool = choosePool(pools.filter((pool) => pool.address !== currentPool?.address), null, { minReserveUsd: minimumPoolReserve, preferStable: false });
    if (!currentPool || !candidatePool) throw new Error('CoinGecko returned fewer than two usable Solana pools');
    const securityMints = [...new Set([currentPool.baseMint, currentPool.quoteMint, candidatePool.baseMint, candidatePool.quoteMint].filter((mint): mint is string => Boolean(mint)))].slice(0, 4);
    const tokenSecurity = await Promise.all(securityMints.map((mint) => fetchTokenSecurity(mint)));
    const detailed = await Promise.all([fetchPoolOhlcv(currentPool.address, 90).catch(() => []), fetchPoolActivity(currentPool.address).catch(() => null), fetchPoolOhlcv(candidatePool.address, 90).catch(() => [])]);
    const [currentOhlcv, currentActivity, candidateOhlcv] = detailed;
    const actualPosition = positionState?.status === 'ok' && positionState.positions[0]?.positionValueUsd !== null ? positionState.positions[0] : null;
    const lpCapitalUsd = actualPosition?.positionValueUsd ?? requestedLpCapitalUsd;
    const currentShare = currentPool.reserveUsd && currentPool.reserveUsd > 0 ? Math.min(1, lpCapitalUsd / currentPool.reserveUsd) : 0;
    const candidateShare = candidatePool.reserveUsd && candidatePool.reserveUsd > 0 ? Math.min(1, lpCapitalUsd / candidatePool.reserveUsd) : 0;
    const currentFeeCapacityE12 = poolFeeCapacityUsdE12(currentPool);
    const candidateFeeCapacityE12 = poolFeeCapacityUsdE12(candidatePool);
    const currentFeePerDayUsd = currentFeeCapacityE12 === null ? null : Number(currentFeeCapacityE12) / 1e12 * currentShare;
    const candidateFeePerDayUsd = candidateFeeCapacityE12 === null ? null : Number(candidateFeeCapacityE12) / 1e12 * candidateShare;
    const feeDeltaPerDayUsd = currentFeePerDayUsd === null || candidateFeePerDayUsd === null ? null : candidateFeePerDayUsd - currentFeePerDayUsd;
    const reduceQuote = await fetchJupiterQuote('So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', rawUnitsForUsd(tradeNotionalUsd, solPrice, 9));
    const priceImpactPct = reduceQuote.priceImpactPct === null || reduceQuote.priceImpactPct === undefined ? null : Math.max(0, Number(reduceQuote.priceImpactPct));
    const routeFeeUsd = routeFeesUsd(reduceQuote, solPrice);
    const reduceCost = executionCostDetailedUsdE12({ notionalUsd: tradeNotionalUsd, priceImpactPct, routeFeeUsd, networkFeeUsd: null });
    const executionCostE12 = reduceCost.costUsdE12;
    const executionCostUsd = executionCostE12 === null ? null : Number(executionCostE12) / 1e12;
    const actualSolRaw = actualPosition ? [actualPosition.tokenA, actualPosition.tokenB].find((token) => token.mint === 'So11111111111111111111111111111111111111112')?.raw : null;
    const migrationQuote = actualSolRaw && BigInt(actualSolRaw) > 0n ? await fetchJupiterQuote('So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', actualSolRaw) : null;
    const migrationPriceImpactPct = migrationQuote?.priceImpactPct == null ? null : Math.max(0, Number(migrationQuote.priceImpactPct));
    const migrationRouteFeeUsd = migrationQuote ? routeFeesUsd(migrationQuote, solPrice) : null;
    const migrationCost = migrationQuote ? executionCostDetailedUsdE12({ notionalUsd: actualSolRaw ? Number(actualSolRaw) / 1e9 * solPrice : 0, priceImpactPct: migrationPriceImpactPct, routeFeeUsd: migrationRouteFeeUsd, networkFeeUsd: null }) : { costUsdE12: null, status: 'unknown' as const, components: { priceImpactUsd: null, routeFeeUsd: null, networkFeeUsd: null } };
    const observedFundingRates = derivatives.status === 'observed' ? derivatives.data.filter((row) => (row.indexId || '').toUpperCase().includes('SOL') || (row.symbol || '').toUpperCase().includes('SOL')).map((row) => row.fundingRate).filter((rate): rate is number => rate !== null && Number.isFinite(rate)).map((rate) => rate * 3 * 365) : [];
    const hedgeFundingScenarios = [...new Set([...observedFundingRates, -0.08, 0, 0.08, 0.2])].slice(0, 8);
    const hedgeAnalyses = hedgeSeriesSettled.flatMap((result) => {
      if (result.status !== 'fulfilled') return [];
      const aligned = alignedHedgeSeries(result.value.series, solSeries);
      if (aligned.length < 30) return [];
      return [{ id: result.value.id, result: fitOutOfSampleProxyHedge(aligned, { trainFraction: 0.7, roundTripFeeBps: 20, annualFundingRates: hedgeFundingScenarios }) }];
    });
    const selectedHedge = [...hedgeAnalyses].filter((candidate) => candidate.result.validation?.candidateEligible).sort((a, b) => (b.result.validation?.drawdownReduction || 0) - (a.result.validation?.drawdownReduction || 0))[0] || null;
    const hedgeCostUsd = selectedHedge ? tradeNotionalUsd * selectedHedge.result.costModel.roundTripFeeBps / 10000 : null;
    const hedgeOffsetUsd = selectedHedge ? Math.max(0, selectedHedge.result.unseenTest.drawdownReduction) * lpCapitalUsd : 0;
    const liquidationScenarios = selectedHedge ? hedgeFundingScenarios.flatMap((annualFundingRate) => [5, 10, 20].map((leverage) => hedgeLiquidationStress({ rows: selectedHedge.result.testReturns, beta: selectedHedge.result.trainOnlyFit.beta, leverage, annualFundingRate }))) : [];
    const currentDrawdown = historicalDrawdown(currentOhlcv.map((row) => row.close));
    const candidateDrawdown = historicalDrawdown(candidateOhlcv.map((row) => row.close));
    const currentRiskUsd = currentDrawdown === null ? null : currentDrawdown * lpCapitalUsd;
    const candidateRiskUsd = candidateDrawdown === null ? null : candidateDrawdown * lpCapitalUsd;
    const reduceFraction = Math.min(1, tradeNotionalUsd / Math.max(lpCapitalUsd, tradeNotionalUsd));
    const hedgeRiskUsd = selectedHedge ? Math.max(0, selectedHedge.result.unseenTest.hedgedMaxDrawdown) * lpCapitalUsd : currentRiskUsd;
    const feeDataStatus = currentPool.feePercent !== null && candidatePool.feePercent !== null ? 'observed' : 'not-published-by-selected-pools';
    const objective = ['risk-adjusted-capital', 'fee-income', 'liquidity-release', 'risk-reduction'].includes(body.objective || '') ? body.objective as 'risk-adjusted-capital' | 'fee-income' | 'liquidity-release' | 'risk-reduction' : 'risk-adjusted-capital';
    const currentRiskE12 = currentRiskUsd === null ? null : decimalToScaled(currentRiskUsd).toString();
    const candidateRiskE12 = candidateRiskUsd === null ? null : decimalToScaled(candidateRiskUsd).toString();
    const hedgeRiskE12 = hedgeRiskUsd === null ? null : decimalToScaled(hedgeRiskUsd).toString();
    const feeDeltaE12 = feeDeltaPerDayUsd === null ? null : decimalToScaled(feeDeltaPerDayUsd).toString();
    const result = evaluateDecision({
      objective,
      startingEquityUsdE12: decimalToScaled(startingEquityUsd).toString(),
      migrationCostUsdE12: migrationCost.costUsdE12,
      dailyFeeDeltaUsdE12: feeDeltaE12,
      hedgeCostUsdE12: hedgeCostUsd === null ? null : decimalToScaled(hedgeCostUsd).toString(),
      hedgeDownsideOffsetUsdE12: decimalToScaled(hedgeOffsetUsd).toString(),
      horizonDays,
      stayCostUsdE12: '0',
      withdrawCostUsdE12: null,
      reduceCostUsdE12: reduceCost.costUsdE12,
      riskByAlternativeUsdE12: {
        stay: currentRiskE12,
        withdraw: '0',
        migrate: candidateRiskE12,
        reduce: currentRiskUsd === null ? null : decimalToScaled(currentRiskUsd * (1 - reduceFraction)).toString(),
        'stay-hedge': hedgeRiskE12,
        'migrate-hedge': candidateRiskUsd === null || hedgeRiskUsd === null ? null : decimalToScaled(Math.min(candidateRiskUsd, hedgeRiskUsd)).toString(),
      },
      riskReductionByAlternativeUsdE12: {
        stay: '0',
        withdraw: currentRiskE12,
        reduce: currentRiskUsd === null ? null : decimalToScaled(currentRiskUsd * reduceFraction).toString(),
        migrate: currentRiskUsd === null || candidateRiskUsd === null ? null : decimalToScaled(Math.max(0, currentRiskUsd - candidateRiskUsd)).toString(),
        'stay-hedge': decimalToScaled(hedgeOffsetUsd).toString(),
        'migrate-hedge': candidateRiskUsd === null ? null : decimalToScaled(Math.min(candidateRiskUsd, hedgeOffsetUsd)).toString(),
      },
      liquidityReleaseByAlternativeUsdE12: { stay: '0', withdraw: decimalToScaled(lpCapitalUsd).toString(), migrate: '0', reduce: decimalToScaled(tradeNotionalUsd).toString(), 'stay-hedge': '0', 'migrate-hedge': '0' },
      costByAlternativeUsdE12: {
        stay: '0',
        withdraw: null,
        migrate: migrationCost.costUsdE12,
        reduce: reduceCost.costUsdE12,
        'stay-hedge': hedgeCostUsd === null ? null : decimalToScaled(hedgeCostUsd).toString(),
        'migrate-hedge': migrationCost.costUsdE12 === null || hedgeCostUsd === null ? null : (BigInt(migrationCost.costUsdE12) + decimalToScaled(hedgeCostUsd)).toString(),
      },
      costStatusByAlternative: { stay: 'zero', withdraw: 'unknown', migrate: migrationCost.status, reduce: reduceCost.status, 'stay-hedge': hedgeCostUsd === null ? 'unknown' : 'modeled', 'migrate-hedge': migrationCost.costUsdE12 === null || hedgeCostUsd === null ? 'unknown' : 'modeled' },
      benefitStatusByAlternative: { migrate: feeDeltaE12 === null ? 'unknown' : 'modeled', 'migrate-hedge': feeDeltaE12 === null ? 'unknown' : 'modeled' },
      expectedBenefitByAlternativeUsdE12: { migrate: feeDeltaE12 === null ? null : decimalToScaled(feeDeltaPerDayUsd! * horizonDays).toString(), 'migrate-hedge': feeDeltaE12 === null ? null : decimalToScaled(feeDeltaPerDayUsd! * horizonDays).toString() },
    });
    if (feeDataStatus !== 'observed') {
      for (const alternative of result.alternatives) {
        if (alternative.id === 'migrate' || alternative.id === 'migrate-hedge') alternative.feasibility = 'pool-fee-data-gated';
      }
    }
    const frontierCost = (id: string) => ({ stay: '0', withdraw: null, migrate: migrationCost.costUsdE12, reduce: reduceCost.costUsdE12, 'stay-hedge': hedgeCostUsd === null ? null : decimalToScaled(hedgeCostUsd).toString(), 'migrate-hedge': migrationCost.costUsdE12 === null || hedgeCostUsd === null ? null : (BigInt(migrationCost.costUsdE12) + decimalToScaled(hedgeCostUsd)).toString() } as Record<string, string | null>)[id] ?? null;
    const frontierBenefit = (id: string) => ({ stay: '0', withdraw: '0', migrate: feeDeltaE12 === null ? null : decimalToScaled(feeDeltaPerDayUsd! * horizonDays).toString(), reduce: '0', 'stay-hedge': '0', 'migrate-hedge': feeDeltaE12 === null ? null : decimalToScaled(feeDeltaPerDayUsd! * horizonDays).toString() } as Record<string, string | null>)[id] ?? null;
    const frontierRisk = (id: string) => ({ stay: currentRiskE12, withdraw: '0', migrate: candidateRiskE12, reduce: currentRiskUsd === null ? null : decimalToScaled(currentRiskUsd * (1 - reduceFraction)).toString(), 'stay-hedge': hedgeRiskE12, 'migrate-hedge': candidateRiskUsd === null || hedgeRiskUsd === null ? null : decimalToScaled(Math.min(candidateRiskUsd, hedgeRiskUsd)).toString() } as Record<string, string | null>)[id] ?? null;
    const frontierRiskReduction = (id: string) => ({ stay: '0', withdraw: currentRiskE12, migrate: currentRiskUsd === null || candidateRiskUsd === null ? null : decimalToScaled(Math.max(0, currentRiskUsd - candidateRiskUsd)).toString(), reduce: currentRiskUsd === null ? null : decimalToScaled(currentRiskUsd * reduceFraction).toString(), 'stay-hedge': decimalToScaled(hedgeOffsetUsd).toString(), 'migrate-hedge': candidateRiskUsd === null ? null : decimalToScaled(Math.min(candidateRiskUsd, hedgeOffsetUsd)).toString() } as Record<string, string | null>)[id] ?? null;
    const frontierRelease = (id: string) => ({ stay: '0', withdraw: decimalToScaled(lpCapitalUsd).toString(), migrate: '0', reduce: decimalToScaled(tradeNotionalUsd).toString(), 'stay-hedge': '0', 'migrate-hedge': '0' } as Record<string, string | null>)[id] ?? null;
    const frontierActions: Array<{ id: string; label: string; action: 'stay' | 'reduce' | 'withdraw' | 'migrate' | 'hedge'; allocationBps: number }> = [
      { id: 'stay', label: 'Stay in range', action: 'stay', allocationBps: 10_000 },
      { id: 'withdraw', label: 'Withdraw to stablecoin', action: 'withdraw', allocationBps: 0 },
      { id: 'migrate', label: 'Migrate to candidate pool', action: 'migrate', allocationBps: 10_000 },
      { id: 'reduce', label: 'Reduce spot exposure', action: 'reduce', allocationBps: Math.round((1 - reduceFraction) * 10_000) },
      { id: 'stay-hedge', label: 'Stay plus portfolio hedge', action: 'hedge', allocationBps: 10_000 },
      { id: 'migrate-hedge', label: 'Migrate plus portfolio hedge', action: 'hedge', allocationBps: 10_000 },
    ];
    const frontier = evaluateCapitalFrontier({ startingCapitalUsdE12: decimalToScaled(startingEquityUsd).toString(), startingInventoryByMint: { USD: decimalToScaled(startingEquityUsd).toString() }, horizonDays, objective, alternatives: frontierActions.map((alternative) => ({ ...alternative, startingInventoryByMint: { USD: decimalToScaled(startingEquityUsd).toString() }, expectedBenefitUsdE12: frontierBenefit(alternative.id), transitionCostUsdE12: frontierCost(alternative.id), ongoingCostUsdE12: '0', downsideUsdE12: frontierRisk(alternative.id), riskReductionUsdE12: frontierRiskReduction(alternative.id), liquidityReleaseUsdE12: frontierRelease(alternative.id), expectedBenefitPerDayUsdE12: alternative.id === 'migrate' || alternative.id === 'migrate-hedge' ? feeDeltaE12 : '0', evidenceStatus: alternative.id === 'stay' || alternative.id === 'withdraw' || alternative.id === 'reduce' ? 'observed' : 'modeled' })) });
    return NextResponse.json({ id: `decision_${Date.now().toString(36)}`, mode: 'live-intelligence', objective, createdAt: new Date().toISOString(), result, frontier, inputs: { startingEquityUsd, tradeNotionalUsd, lpCapitalUsd, horizonDays, address: body.address || null, currentPool: currentPool.address, candidatePool: candidatePool.address, currentShare, candidateShare, currentFeePerDayUsd, candidateFeePerDayUsd, feeDeltaPerDayUsd, feeDataStatus, executionCostUsd, hedgeCostUsd, hedgeDownsideOffsetUsd: hedgeOffsetUsd, quote: reduceQuote, quoteActions: { reduce: reduceQuote, migration: migrationQuote }, costStatus: { reduce: reduceCost.status, migration: migrationCost.status, hedge: hedgeCostUsd === null ? 'unknown' : 'modeled' } }, evidence: { marketSource: 'CoinGecko Pro REST + Onchain/GeckoTerminal', accounting: 'integer ledger with raw-unit conservation and a shared capital frontier', selectedPool: currentPool, candidatePool, currentPoolOhlcv: currentOhlcv.slice(-30), currentPoolActivity: currentActivity, coinGeckoAnalyst: { derivatives, tokenSecurity: Object.fromEntries(securityMints.map((mint, index) => [mint, tokenSecurity[index]])), fundingRatesUsedAnnualized: hedgeFundingScenarios }, hedge: { selectedAsset: selectedHedge?.id || null, analyses: hedgeAnalyses, liquidationScenarios, fundingStatus: derivatives.status === 'observed' ? 'CoinGecko derivatives funding was used as a disclosed sensitivity alongside fallback stress rates; it is not asserted to be venue-specific margin truth.' : 'No CoinGecko derivatives funding observation was available; sensitivity-only rates were used.', rejectionReasons: hedgeAnalyses.filter((candidate) => !candidate.result.validation?.candidateEligible).map((candidate) => ({ id: candidate.id, reason: candidate.result.validation?.rejectionReason })) }, orca: positionState || { status: 'paper-input', note: 'No owner address supplied; LP capital is an explicit paper input.' }, quoteValidity: reduceQuote.validity, costStatus: { priceImpact: priceImpactPct === null ? 'unknown' : 'observed-percent', routeFees: routeFeeUsd === null ? 'unknown' : 'observed', networkFee: 'unknown' }, limitations: ['Pool fee capacity is gross pool volume × observed fee percentage scaled by explicit paper LP share; it is not a promise of personal fee income.', feeDataStatus === 'observed' ? 'Selected pool fee percentages were published by CoinGecko for this observation.' : 'Selected pool fee percentages were not published by CoinGecko for this observation; migration benefits are data-gated rather than treated as zero-cost or guaranteed.', 'Each alternative uses its own transition quote or remains cost-unknown; a reduce quote is never reused for withdrawal, migration or hedge.', 'Jupiter order data is an executable quote observation, not a fill.', 'Hedge funding and liquidation are sensitivity inputs until a live venue-specific risk feed is proven.', 'Avoided downside is reported as modeled risk reduction and is never added to realized or expected return.', 'Security, holder concentration and derivatives metadata remain explicitly unavailable when the entitled endpoint does not return them.'] } });
  } catch (error) {
    return NextResponse.json({ error: 'Decision requires fresh CoinGecko observations, two explicit paper capital inputs, and a bounded Jupiter quote.', detail: process.env.NODE_ENV === 'development' ? String(error) : undefined }, { status: 400 });
  }
}
