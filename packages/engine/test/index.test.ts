import { describe, expect, it } from 'vitest';
import { assertEquityConservation, assertSwapConservation, assertUniqueLedgerComponentIds, createPaperRun, decimalToScaled, evaluateDecision, executionCostUsdE12, fitOutOfSampleProxyHedge, hedgeLiquidationStress, perpetualEquityUsdE12, tokenValueUsdE12, valueTokenLots, valueTokenLotsDetailed } from '../src/index';

describe('KEEL integer ledger', () => {
  it('scales decimal values without floating point', () => {
    expect(decimalToScaled('0.000001')).toBe(1_000_000n);
    expect(tokenValueUsdE12('1234567', 6, '2')).toBe(2_469_134_000_000n);
  });
  it('separates LP principal, fees and rewards', () => {
    expect(valueTokenLots([{ mint: 'A', decimals: 6, principalRaw: '1000000', uncollectedFeeRaw: '250000', unclaimedRewardRaw: '500000' }], { A: '1' })).toBe(1_750_000_000_000n);
    expect(valueTokenLotsDetailed([{ mint: 'A', decimals: 6, principalRaw: '1000000' }], { A: '1' }).unknownComponents).toEqual([{ mint: 'A', component: 'fee' }, { mint: 'A', component: 'reward' }]);
  });
  it('does not count perp notional as equity', () => {
    expect(perpetualEquityUsdE12({ collateralUsdE12: '1000000000000', unrealizedPnlUsdE12: '-200000000000', fundingOwedUsdE12: '10000000000', unsettledFeesUsdE12: '5000000000' })).toBe(785_000_000_000n);
  });
  it('checks conservation and unique identities', () => {
    expect(assertEquityConservation({ openingEquityUsdE12: '1000', closingEquityUsdE12: '955', realizedPnlUsdE12: '-40', itemizedCostsUsdE12: '5' }).pass).toBe(true);
    expect(assertUniqueLedgerComponentIds([{ componentId: 'wallet:1' }, { componentId: 'wallet:1' }]).pass).toBe(false);
    expect(assertSwapConservation({ inputBeforeRaw: '100', inputAfterRaw: '40', outputBeforeRaw: '0', outputAfterRaw: '59', inputDebitRaw: '60', minOutputRaw: '50', maxInputDebitRaw: '60' }).pass).toBe(true);
  });
  it('does not convert a quote into a completed paper fill', () => {
    const run = createPaperRun({ amountUsd: 100, quote: { inputMint: 'SOL', outputMint: 'USDC', outAmount: '1500', priceImpactPct: '0.2' }, executionCostsUsd: { immediate: 0.12, scheduled: 0.08, liquidityAware: 0.05 }, statuses: { immediate: 'quote-observed', scheduled: 'forward-observed', liquidityAware: 'liquidity-gate-passed' } });
    expect(run.mode).toBe('paper');
    expect(run.policies).toHaveLength(3);
    expect(new Set(run.policies.map((policy) => policy.id)).size).toBe(3);
    expect(run.policies.map((policy) => policy.costUsd)).toEqual([0.12, 0.08, 0.05]);
    expect(run.policies.map((policy) => policy.completedPct)).toEqual([0, 0, 0]);
  });
  it('treats Jupiter price impact as a percentage, not basis points', () => {
    expect(executionCostUsdE12({ notionalUsd: 100, priceImpactPct: 1 })).toBe(1_000_000_000_000n);
  });
  it('returns a unified decision comparison', () => {
    const result = evaluateDecision({ startingEquityUsdE12: '5000000', migrationCostUsdE12: '4500', dailyFeeDeltaUsdE12: '900', hedgeCostUsdE12: '1200', hedgeDownsideOffsetUsdE12: '5000', horizonDays: 5 });
    expect(result.alternatives.map((x) => x.id)).toContain('migrate-hedge');
  });
  it('uses caller-provided risk and cost observations without fixture amounts', () => {
    const result = evaluateDecision({ startingEquityUsdE12: '10000000000000', migrationCostUsdE12: '123000000000', dailyFeeDeltaUsdE12: '45600000000', hedgeCostUsdE12: '78000000000', hedgeDownsideOffsetUsdE12: '90000000000', stayCostUsdE12: '11000000000', withdrawCostUsdE12: '12000000000', reduceCostUsdE12: '13000000000', riskByAlternativeUsdE12: { stay: '140000000000', withdraw: '150000000000', migrate: '160000000000', reduce: '170000000000', 'stay-hedge': '180000000000', 'migrate-hedge': '190000000000' }, horizonDays: 3 });
    expect(result.alternatives.find((item) => item.id === 'withdraw')?.costUsd).toBe(0.012);
    expect(result.alternatives.find((item) => item.id === 'stay')?.downsideUsd).toBe(0.14);
  });
  it('keeps avoided downside out of expected return and exposes objective scoring', () => {
    const result = evaluateDecision({ objective: 'risk-reduction', startingEquityUsdE12: '10000000000000', migrationCostUsdE12: '10000000000', dailyFeeDeltaUsdE12: '0', hedgeCostUsdE12: '20000000000', hedgeDownsideOffsetUsdE12: '0', horizonDays: 5, riskByAlternativeUsdE12: { stay: '500000000000', 'stay-hedge': '200000000000' }, riskReductionByAlternativeUsdE12: { 'stay-hedge': '300000000000' } });
    const hedge = result.alternatives.find((item) => item.id === 'stay-hedge');
    expect(hedge?.benefitUsd).toBe(0);
    expect(hedge?.riskReductionUsd).toBe(0.3);
    expect(hedge?.objectiveScoreUsd).toBe(0.28);
  });
  it('fits a held-out proxy hedge from observed synchronized prices', () => {
    const series = Array.from({ length: 80 }, (_, index) => ({ timestamp: index * 86400000, proxyUsd: 100 + index, assetUsd: 200 + index * 1.5 }));
    const result = fitOutOfSampleProxyHedge(series);
    expect(result.coverage.testCount).toBeGreaterThan(0);
    expect(result.trainOnlyFit.beta).toBeGreaterThan(0);
    expect(result.costModel.fundingRatesAreSensitivity).toBe(true);
  });
  it('replays margin and liquidation stress on held-out hedge returns', () => {
    const stress = hedgeLiquidationStress({ rows: [{ timestamp: 86400000, assetReturn: -0.2, proxyReturn: 0.2 }], beta: 1, leverage: 20, annualFundingRate: 0.2 });
    expect(stress.maintenanceFractionAssumption).toBe(0.03);
    expect(stress.liquidated).toBe(true);
    expect(stress.liquidation?.testIndex).toBe(0);
  });
});
