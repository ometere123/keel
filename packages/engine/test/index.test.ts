import { describe, expect, it } from 'vitest';
import { appendForwardObservation, assertEquityConservation, assertSwapConservation, assertUniqueLedgerComponentIds, buildExecutionCapacityCurve, capitalMovementHurdle, compareLpWithHold, createForwardExperiment, createPaperRun, decimalToScaled, evaluateCapitalFrontier, evaluateDecision, evaluateScenario, evaluateScenarioDetailed, executionCostDetailedUsdE12, executionCostUsdE12, fitOutOfSampleProxyHedge, hedgeLiquidationStress, perpetualEquityDetailedUsdE12, perpetualEquityUsdE12, recordForwardOutcome, replayForwardExperiment, tokenValueUsdE12, valueTokenLots, valueTokenLotsDetailed } from '../src/index';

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
    expect(executionCostUsdE12({ notionalUsd: 100, priceImpactPct: 1, routeFeeUsd: 0, networkFeeUsd: 0 })).toBe(1_000_000_000_000n);
    expect(() => executionCostUsdE12({ notionalUsd: 100, priceImpactPct: 1 })).toThrow(/unknown/);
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
  it('does not turn an unknown network cost into zero', () => {
    expect(executionCostDetailedUsdE12({ notionalUsd: 100, priceImpactPct: 1, routeFeeUsd: 0.2, networkFeeUsd: null }).costUsdE12).toBeNull();
    expect(compareLpWithHold({ initialDeposits: [{ mint: 'A', decimals: 6, raw: '1000000' }], currentPosition: [{ mint: 'A', decimals: 6, principalRaw: '1000000', feeStatus: 'zero', rewardStatus: 'zero' }], collectedFees: [], pricesByMint: { A: '1' } }).lpVsHoldAfterNetworkCostsUsdE12).toBeNull();
    expect(evaluateDecision({ startingEquityUsdE12: decimalToScaled('100').toString(), migrationCostUsdE12: null, dailyFeeDeltaUsdE12: null, hedgeCostUsdE12: null, hedgeDownsideOffsetUsdE12: null, horizonDays: 1 }).alternatives.find((item) => item.id === 'stay')?.downsideUsd).toBeNull();
  });
  it('keeps incomplete scenario and perp evidence typed instead of defaulting to zero', () => {
    expect(perpetualEquityDetailedUsdE12({ collateralUsdE12: '1000', unrealizedPnlUsdE12: null, fundingOwedUsdE12: '0', unsettledFeesUsdE12: '0' })).toEqual({ equityUsdE12: null, status: 'insufficient-evidence', unknownFields: ['unrealizedPnlUsdE12'] });
    expect(evaluateScenarioDetailed({ name: 'missing-fill', startingEquityUsdE12: '1000', realizedPnlUsdE12: null, executionCostUsdE12: '0', fundingPaidUsdE12: '0', withdrawalCostUsdE12: '0', migrationCostUsdE12: '0' }).status).toBe('insufficient-evidence');
    expect(() => evaluateScenario({ name: 'missing-fill', startingEquityUsdE12: '1000', realizedPnlUsdE12: null, executionCostUsdE12: '0', fundingPaidUsdE12: '0', withdrawalCostUsdE12: '0', migrationCostUsdE12: '0' })).toThrow(/unknown/);
  });
  it('calculates movement hurdles and rejects benefit that cannot repay cost', () => {
    expect(capitalMovementHurdle({ transitionCostUsdE12: '300', ongoingCostUsdE12: '50', expectedIncrementalBenefitUsdE12: '349', expectedIncrementalBenefitPerDayUsdE12: '10', horizonDays: 30 }).status).toBe('reject');
    expect(capitalMovementHurdle({ transitionCostUsdE12: '300', ongoingCostUsdE12: '50', expectedIncrementalBenefitUsdE12: '350', expectedIncrementalBenefitPerDayUsdE12: '10', horizonDays: 30 }).breakEvenDays).toBe(35);
    expect(capitalMovementHurdle({ transitionCostUsdE12: null, ongoingCostUsdE12: '0', expectedIncrementalBenefitUsdE12: '100', horizonDays: 5 }).status).toBe('insufficient-evidence');
  });
  it('evaluates a common-capital frontier and marks dominated alternatives', () => {
    const inventory = { SOL: '1000000000', USDC: '100000000' };
    const frontier = evaluateCapitalFrontier({ startingCapitalUsdE12: decimalToScaled('100').toString(), startingInventoryByMint: inventory, horizonDays: 5, objective: 'risk-adjusted-capital', alternatives: [
      { id: 'stay', label: 'Stay', action: 'stay', allocationBps: 10000, startingInventoryByMint: inventory, expectedBenefitUsdE12: '0', transitionCostUsdE12: '0', ongoingCostUsdE12: '0', downsideUsdE12: '200', riskReductionUsdE12: '0', liquidityReleaseUsdE12: '0', evidenceStatus: 'observed' },
      { id: 'partial', label: 'Partial', action: 'reduce', allocationBps: 5000, startingInventoryByMint: inventory, expectedBenefitUsdE12: '120', transitionCostUsdE12: '20', ongoingCostUsdE12: '0', downsideUsdE12: '80', riskReductionUsdE12: '120', liquidityReleaseUsdE12: '40', evidenceStatus: 'modeled' },
      { id: 'full', label: 'Full', action: 'reduce', allocationBps: 10000, startingInventoryByMint: inventory, expectedBenefitUsdE12: '100', transitionCostUsdE12: '20', ongoingCostUsdE12: '0', downsideUsdE12: '80', riskReductionUsdE12: '120', liquidityReleaseUsdE12: '40', evidenceStatus: 'modeled' },
    ] });
    expect(frontier.selectedId).toBe('partial');
    expect(frontier.alternatives.find((item) => item.id === 'full')?.dominatedBy).toEqual(['partial']);
  });
  it('builds size-specific execution capacity without reusing a quote', () => {
    const curve = buildExecutionCapacityCurve({ inputMint: 'SOL', outputMint: 'USDC', quotes: [
      { quoteId: 'small', inputMint: 'SOL', outputMint: 'USDC', inputAmountRaw: '100000000', outputAmountRaw: '9900000', notionalUsd: 10, observedAt: '2026-12-10T00:00:00.000Z', priceImpactPct: 0.1, routeFeeUsd: 0.01, networkFeeUsd: 0.001 },
      { quoteId: 'large', inputMint: 'SOL', outputMint: 'USDC', inputAmountRaw: '1000000000', outputAmountRaw: '97000000', notionalUsd: 100, observedAt: '2026-12-10T00:00:01.000Z', priceImpactPct: 3, routeFeeUsd: 0.02, networkFeeUsd: 0.001 },
    ] });
    expect(curve.points.map((point) => point.quoteId)).toEqual(['small', 'large']);
    expect(curve.points[0].outputPerInput).toBeGreaterThan(curve.points[1].outputPerInput as number);
    expect(() => buildExecutionCapacityCurve({ inputMint: 'SOL', outputMint: 'USDC', quotes: [{ quoteId: 'reuse', inputMint: 'SOL', outputMint: 'USDC', inputAmountRaw: '100', outputAmountRaw: '100', notionalUsd: 1, observedAt: '2026-12-10T00:00:00.000Z', priceImpactPct: 0, routeFeeUsd: 0, networkFeeUsd: 0 }, { quoteId: 'reuse-again', inputMint: 'SOL', outputMint: 'USDC', inputAmountRaw: '100', outputAmountRaw: '100', notionalUsd: 1, observedAt: '2026-12-10T00:00:01.000Z', priceImpactPct: 0, routeFeeUsd: 0, networkFeeUsd: 0 }] })).toThrow(/reused/);
  });
  it('records a forward stream with independent later-policy fills and outcome evaluation', () => {
    const start = createForwardExperiment({ id: 'paper-forward', streamId: 'stream-forward', startedAt: '2026-12-10T00:00:00.000Z', scheduledAt: '2026-12-10T00:01:00.000Z', deadlineAt: '2026-12-10T00:02:00.000Z', requestedNotionalUsdE12: decimalToScaled('100').toString(), requestedInputRaw: '1000000000', inputMint: 'SOL', outputMint: 'USDC', inputDecimals: 9, outputDecimals: 6 });
    const first = appendForwardObservation(start, { streamId: 'stream-forward', sequence: 0, observedAt: '2026-12-10T00:00:10.000Z', inputMint: 'SOL', outputMint: 'USDC', inputAmountRaw: '1000000000', outputAmountRaw: '99000000', priceImpactPct: 1, routeFeeUsdE12: '1000000000', networkFeeUsdE12: '2000000000', reserveUsd: 1000, volumeUsd24h: 500 });
    expect(first.policies.map((policy) => policy.status)).toEqual(['modeled-fill', 'waiting', 'waiting']);
    const second = appendForwardObservation(first, { streamId: 'stream-forward', sequence: 1, observedAt: '2026-12-10T00:01:10.000Z', inputMint: 'SOL', outputMint: 'USDC', inputAmountRaw: '1000000000', outputAmountRaw: '100000000', priceImpactPct: 2, routeFeeUsdE12: '1000000000', networkFeeUsdE12: '2000000000', reserveUsd: 10000, volumeUsd24h: 5000 });
    expect(second.observations).toHaveLength(2);
    expect(second.policies.map((policy) => policy.completionPct)).toEqual([100, 100, 100]);
    expect(new Set(second.policies.map((policy) => policy.fillObservationSequence))).toEqual(new Set([0, 1]));
    expect(second.policies[1].costUsdE12).toBe('2003000000000');
    const outcome = recordForwardOutcome(second, { markedAt: '2026-12-10T00:01:30.000Z', pricesByMint: { SOL: 100, USDC: 1 } });
    expect(outcome.lifecycleStatus).toBe('outcome-evaluated');
    expect(outcome.policies.every((policy) => policy.outcome?.status === 'evaluated')).toBe(true);
    const replay = replayForwardExperiment(outcome);
    expect(replay.policies).toEqual(outcome.policies);
    expect(replay.finalOutcomePricesByMint).toEqual({ SOL: 100, USDC: 1 });
  });
  it('rejects an observation quoted for unrelated raw token quantity', () => {
    const state = createForwardExperiment({ id: 'paper-mismatch', startedAt: '2026-12-10T00:00:00.000Z', deadlineAt: '2026-12-10T00:02:00.000Z', requestedNotionalUsdE12: decimalToScaled('10').toString(), requestedInputRaw: '100000000', inputMint: 'SOL', outputMint: 'USDC', inputDecimals: 9, outputDecimals: 6 });
    expect(() => appendForwardObservation(state, { streamId: state.streamId, sequence: 0, observedAt: '2026-12-10T00:00:10.000Z', inputMint: 'SOL', outputMint: 'USDC', inputAmountRaw: '1000000000', outputAmountRaw: '10000000', priceImpactPct: 1, routeFeeUsdE12: '0', networkFeeUsdE12: '0' })).toThrow(/amount/);
  });
  it('makes liquidity release a distinct decision objective', () => {
    const result = evaluateDecision({ objective: 'liquidity-release', startingEquityUsdE12: decimalToScaled('1000').toString(), migrationCostUsdE12: '1000000000', dailyFeeDeltaUsdE12: null, hedgeCostUsdE12: null, hedgeDownsideOffsetUsdE12: null, horizonDays: 5, withdrawCostUsdE12: null, liquidityReleaseByAlternativeUsdE12: { withdraw: decimalToScaled('500').toString() }, costByAlternativeUsdE12: { withdraw: null } });
    const withdraw = result.alternatives.find((item) => item.id === 'withdraw');
    expect(withdraw?.objectiveScoreUsd).toBeNull();
    expect(withdraw?.liquidityReleaseUsd).toBe(500);
  });
});
