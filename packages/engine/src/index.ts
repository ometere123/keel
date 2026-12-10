export const USD_SCALE = 1_000_000_000_000n;

export type TokenLot = {
  mint: string;
  decimals: number;
  principalRaw: string;
  uncollectedFeeRaw?: string;
  unclaimedRewardRaw?: string;
  feeStatus?: 'observed' | 'zero' | 'unknown';
  rewardStatus?: 'observed' | 'zero' | 'unknown';
};

export type DecisionInputs = {
  startingEquityUsdE12: string;
  migrationCostUsdE12: string;
  dailyFeeDeltaUsdE12: string;
  hedgeCostUsdE12: string;
  hedgeDownsideOffsetUsdE12: string;
  horizonDays: number;
  objective?: 'risk-adjusted-capital' | 'fee-income' | 'liquidity-release' | 'risk-reduction';
  stayCostUsdE12?: string;
  withdrawCostUsdE12?: string;
  reduceCostUsdE12?: string;
  riskByAlternativeUsdE12?: Record<string, string>;
  riskReductionByAlternativeUsdE12?: Record<string, string>;
  expectedBenefitByAlternativeUsdE12?: Record<string, string>;
};

export type ObservedPool = {
  address: string;
  reserveUsd: number | null;
  volumeUsd24h: number | null;
  feePercent: number | null;
  priceUsd?: number | null;
};

export function decimalToScaled(value: string | number | bigint, scale = 12): bigint {
  if (typeof value === 'bigint') return value * 10n ** BigInt(scale);
  const normalized = String(value).trim();
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) throw new Error(`invalid decimal: ${normalized}`);
  const negative = normalized.startsWith('-');
  const unsigned = negative ? normalized.slice(1) : normalized;
  const [whole, fraction = ''] = unsigned.split('.');
  const digits = (fraction + '0'.repeat(scale)).slice(0, scale);
  const scaled = BigInt(whole) * 10n ** BigInt(scale) + BigInt(digits || '0');
  return negative ? -scaled : scaled;
}

export function tokenValueUsdE12(rawUnits: string | bigint, decimals: number, priceUsd: string | number): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 30) throw new Error('invalid token decimals');
  return BigInt(rawUnits) * decimalToScaled(priceUsd) / 10n ** BigInt(decimals);
}

export function valueTokenLots(lots: TokenLot[], pricesByMint: Record<string, string | number> | Map<string, string | number>): bigint {
  return lots.reduce((sum, lot) => {
    const price = pricesByMint instanceof Map ? pricesByMint.get(lot.mint) : pricesByMint[lot.mint];
    if (price === undefined) throw new Error(`missing price for ${lot.mint}`);
    const raw = BigInt(lot.principalRaw) + BigInt(lot.uncollectedFeeRaw ?? '0') + BigInt(lot.unclaimedRewardRaw ?? '0');
    return sum + tokenValueUsdE12(raw, lot.decimals, price);
  }, 0n);
}

export function valueTokenLotsDetailed(lots: TokenLot[], pricesByMint: Record<string, string | number> | Map<string, string | number>) {
  const unknownComponents: Array<{ mint: string; component: 'fee' | 'reward' }> = [];
  const value = lots.reduce((sum, lot) => {
    const price = pricesByMint instanceof Map ? pricesByMint.get(lot.mint) : pricesByMint[lot.mint];
    if (price === undefined) throw new Error(`missing price for ${lot.mint}`);
    let raw = BigInt(lot.principalRaw);
    if (lot.feeStatus === 'unknown' || (lot.uncollectedFeeRaw === undefined && lot.feeStatus !== 'zero')) unknownComponents.push({ mint: lot.mint, component: 'fee' });
    else raw += BigInt(lot.uncollectedFeeRaw ?? '0');
    if (lot.rewardStatus === 'unknown' || (lot.unclaimedRewardRaw === undefined && lot.rewardStatus !== 'zero')) unknownComponents.push({ mint: lot.mint, component: 'reward' });
    else raw += BigInt(lot.unclaimedRewardRaw ?? '0');
    return sum + tokenValueUsdE12(raw, lot.decimals, price);
  }, 0n);
  return { valueUsdE12: value.toString(), unknownComponents };
}

export function perpetualEquityUsdE12(input: {
  collateralUsdE12: string;
  unrealizedPnlUsdE12?: string;
  fundingOwedUsdE12?: string;
  unsettledFeesUsdE12?: string;
}): bigint {
  return BigInt(input.collateralUsdE12) + BigInt(input.unrealizedPnlUsdE12 ?? '0') - BigInt(input.fundingOwedUsdE12 ?? '0') - BigInt(input.unsettledFeesUsdE12 ?? '0');
}

export function portfolioEquityUsdE12(input: {
  freeCashUsdE12: string;
  spot: Array<{ rawUnits: string; decimals: number; priceUsd: string }>;
  lp: Array<{ tokens: TokenLot[]; pricesByMint: Record<string, string> }>;
  perpetuals: Array<{ collateralUsdE12: string; unrealizedPnlUsdE12?: string; fundingOwedUsdE12?: string; unsettledFeesUsdE12?: string }>;
}): bigint {
  const spot = input.spot.reduce((sum, item) => sum + tokenValueUsdE12(item.rawUnits, item.decimals, item.priceUsd), 0n);
  const lp = input.lp.reduce((sum, item) => sum + valueTokenLots(item.tokens, item.pricesByMint), 0n);
  const perps = input.perpetuals.reduce((sum, item) => sum + perpetualEquityUsdE12(item), 0n);
  return BigInt(input.freeCashUsdE12) + spot + lp + perps;
}

export function assertUniqueLedgerComponentIds(components: Array<{ componentId?: string }>) {
  const ids = components.map((component) => component.componentId);
  const duplicateIds = ids.filter((id, index) => id && ids.indexOf(id) !== index);
  return { pass: ids.every((id) => typeof id === 'string' && id.length > 0) && duplicateIds.length === 0, duplicateIds };
}

export function assertEquityConservation(input: {
  openingEquityUsdE12: string;
  closingEquityUsdE12: string;
  realizedPnlUsdE12?: string;
  externalFlowsUsdE12?: string;
  itemizedCostsUsdE12?: string;
}) {
  const expected = BigInt(input.openingEquityUsdE12) + BigInt(input.realizedPnlUsdE12 ?? '0') + BigInt(input.externalFlowsUsdE12 ?? '0') - BigInt(input.itemizedCostsUsdE12 ?? '0');
  const actual = BigInt(input.closingEquityUsdE12);
  return { expectedClosingEquityUsdE12: expected.toString(), actualClosingEquityUsdE12: actual.toString(), residualUsdE12: (actual - expected).toString(), pass: actual === expected };
}

export function assertSwapConservation(input: {
  inputBeforeRaw: string;
  inputAfterRaw: string;
  outputBeforeRaw: string;
  outputAfterRaw: string;
  inputDebitRaw: string;
  minOutputRaw: string;
  maxInputDebitRaw: string;
}) {
  const inputDebit = BigInt(input.inputBeforeRaw) - BigInt(input.inputAfterRaw);
  const outputCredit = BigInt(input.outputAfterRaw) - BigInt(input.outputBeforeRaw);
  const checks = {
    input_debit_matches_declared: inputDebit === BigInt(input.inputDebitRaw),
    input_debit_within_cap: inputDebit <= BigInt(input.maxInputDebitRaw),
    output_credit_meets_minimum: outputCredit >= BigInt(input.minOutputRaw),
  };
  return { inputDebitRaw: inputDebit.toString(), outputCreditRaw: outputCredit.toString(), checks, pass: Object.values(checks).every(Boolean) };
}

export function evaluateScenario(input: {
  name: string;
  startingEquityUsdE12: string;
  realizedPnlUsdE12?: string;
  executionCostUsdE12?: string;
  fundingPaidUsdE12?: string;
  withdrawalCostUsdE12?: string;
  migrationCostUsdE12?: string;
}) {
  const costs = BigInt(input.executionCostUsdE12 ?? '0') + BigInt(input.fundingPaidUsdE12 ?? '0') + BigInt(input.withdrawalCostUsdE12 ?? '0') + BigInt(input.migrationCostUsdE12 ?? '0');
  const ending = BigInt(input.startingEquityUsdE12) + BigInt(input.realizedPnlUsdE12 ?? '0') - costs;
  return { name: input.name, startingEquityUsdE12: input.startingEquityUsdE12, realizedPnlUsdE12: input.realizedPnlUsdE12 ?? '0', itemizedCostsUsdE12: costs.toString(), endingEquityUsdE12: ending.toString() };
}

export function compareLpWithHold(input: {
  initialDeposits: Array<{ mint: string; decimals: number; raw: string }>;
  currentPosition: TokenLot[];
  collectedFees: Array<{ mint: string; decimals: number; raw: string }>;
  pricesByMint: Record<string, string | number>;
  networkCostsUsdE12?: string;
}) {
  const hold = valueTokenLotsDetailed(input.initialDeposits.map((x) => ({ ...x, principalRaw: x.raw, feeStatus: 'zero' as const, rewardStatus: 'zero' as const })), input.pricesByMint);
  const current = valueTokenLotsDetailed(input.currentPosition, input.pricesByMint);
  const fees = valueTokenLotsDetailed(input.collectedFees.map((x) => ({ ...x, principalRaw: x.raw, feeStatus: 'zero' as const, rewardStatus: 'zero' as const })), input.pricesByMint);
  const network = BigInt(input.networkCostsUsdE12 ?? '0');
  const holdValue = BigInt(hold.valueUsdE12); const currentValue = BigInt(current.valueUsdE12); const feesValue = BigInt(fees.valueUsdE12);
  return { holdValueUsdE12: hold.valueUsdE12, currentLpUsdE12: current.valueUsdE12, alreadyCollectedFeesUsdE12: fees.valueUsdE12, lpVsHoldGrossUsdE12: (currentValue + feesValue - holdValue).toString(), networkCostsUsdE12: network.toString(), lpVsHoldAfterNetworkCostsUsdE12: (currentValue + feesValue - holdValue - network).toString(), unknownComponents: [...current.unknownComponents, ...fees.unknownComponents], status: current.unknownComponents.length ? 'partial-unknown-fees-or-rewards' : 'complete' };
}

export function poolFeeCapacityUsdE12(pool: ObservedPool) {
  if (pool.volumeUsd24h === null || pool.feePercent === null || !Number.isFinite(pool.volumeUsd24h) || !Number.isFinite(pool.feePercent)) return null;
  return decimalToScaled(pool.volumeUsd24h * pool.feePercent / 100);
}

export function executionCostUsdE12(input: { notionalUsd: number; priceImpactPct?: number | null; routeFeeUsd?: number | null; networkFeeUsd?: number | null }) {
  const impact = Math.max(0, Number(input.priceImpactPct ?? 0)) / 100 * Math.max(0, input.notionalUsd);
  const route = Math.max(0, Number(input.routeFeeUsd ?? 0));
  const network = Math.max(0, Number(input.networkFeeUsd ?? 0));
  return decimalToScaled(impact + route + network);
}

type HedgeRow = { timestamp: number; assetUsd: number; proxyUsd: number };
export type HedgeReturnRow = { timestamp: number; assetReturn: number; proxyReturn: number };

function drawdownFraction(values: number[]) {
  let wealth = 1; let peak = 1; let maximum = 0;
  for (const change of values) { wealth *= 1 + change; peak = Math.max(peak, wealth); maximum = Math.max(maximum, peak > 0 ? 1 - wealth / peak : 0); }
  return Math.max(0, maximum);
}

function hedgeMetrics(rows: HedgeReturnRow[], beta: number) {
  const compounded = (values: number[]) => values.reduce((total, value) => total * (1 + value), 1) - 1;
  const hedgeReturns = rows.map((x) => x.assetReturn - beta * x.proxyReturn);
  const turnover = rows.reduce((sum, x) => sum + Math.abs(beta) * Math.abs(x.proxyReturn), 0);
  return { assetCumulativeReturn: compounded(rows.map((x) => x.assetReturn)), hedgedCumulativeReturn: compounded(hedgeReturns), assetMaxDrawdown: drawdownFraction(rows.map((x) => x.assetReturn)), hedgedMaxDrawdown: drawdownFraction(hedgeReturns), drawdownReduction: drawdownFraction(rows.map((x) => x.assetReturn)) - drawdownFraction(hedgeReturns), dailyNotionalTurnoverFraction: turnover };
}

export function fitOutOfSampleProxyHedge(series: HedgeRow[], options: { trainFraction?: number; validationFraction?: number; roundTripFeeBps?: number; annualFundingRates?: number[] } = {}) {
  const rows = series.filter((x) => Number.isFinite(x.timestamp) && x.assetUsd > 0 && x.proxyUsd > 0).sort((a, b) => a.timestamp - b.timestamp).reduce<HedgeRow[]>((acc, row) => {
    const previous = acc.at(-1);
    if (!previous) return [row];
    const days = (row.timestamp - previous.timestamp) / 86400000;
    if (days > 2) return acc;
    return [...acc, row];
  }, []);
  const returns = rows.slice(1).map((row, index) => ({ timestamp: row.timestamp, assetReturn: row.assetUsd / rows[index].assetUsd - 1, proxyReturn: row.proxyUsd / rows[index].proxyUsd - 1 })).filter((x) => Number.isFinite(x.assetReturn) && Number.isFinite(x.proxyReturn));
  const trainFraction = options.trainFraction ?? 0.5;
  const validationFraction = options.validationFraction ?? 0.2;
  const trainEnd = Math.max(1, Math.floor(returns.length * trainFraction));
  const validationEnd = Math.min(returns.length, trainEnd + Math.max(1, Math.floor(returns.length * validationFraction)));
  const train = returns.slice(0, trainEnd);
  const validation = returns.slice(trainEnd, validationEnd);
  const test = returns.slice(validationEnd);
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  const proxyMean = mean(train.map((x) => x.proxyReturn));
  const assetMean = mean(train.map((x) => x.assetReturn));
  const covariance = mean(train.map((x) => (x.assetReturn - assetMean) * (x.proxyReturn - proxyMean)));
  const proxyVariance = mean(train.map((x) => (x.proxyReturn - proxyMean) ** 2));
  const assetVariance = mean(train.map((x) => (x.assetReturn - assetMean) ** 2));
  const beta = proxyVariance ? covariance / proxyVariance : 0;
  const correlation = proxyVariance && assetVariance ? covariance / Math.sqrt(proxyVariance * assetVariance) : null;
  const validationMetrics = hedgeMetrics(validation, beta);
  const testMetrics = hedgeMetrics(test, beta);
  const roundTripFeeBps = options.roundTripFeeBps ?? 20;
  const fundingScenarios = (options.annualFundingRates ?? [-0.08, 0, 0.08, 0.2]).map((annualRate) => ({ annualRate, hedgedNetReturn: testMetrics.hedgedCumulativeReturn - roundTripFeeBps / 10000 - Math.abs(beta) * annualRate * test.length / 365, unhedgedNetReturn: testMetrics.assetCumulativeReturn - roundTripFeeBps / 10000 }));
  const candidateEligible = Number.isFinite(beta) && beta > 0 && (validationMetrics.drawdownReduction > 0 || validationMetrics.hedgedCumulativeReturn > validationMetrics.assetCumulativeReturn) && (correlation === null || correlation >= 0.1);
  return { status: test.length >= 30 ? 'PASS_TRAIN_VALIDATION_UNTOUCHED_TEST' : 'PARTIAL_SHORT_WINDOW', proxy: 'SOL', coverage: { rowCount: rows.length, returnCount: returns.length, trainCount: train.length, validationCount: validation.length, testCount: test.length, trainFraction, validationFraction, testFraction: Math.max(0, 1 - trainFraction - validationFraction) }, trainOnlyFit: { beta, correlation }, validation: { ...validationMetrics, candidateEligible, rejectionReason: candidateEligible ? null : 'Validation did not show positive hedge value or correlation was unsuitable.' }, unseenTest: testMetrics, costModel: { roundTripFeeBps, fundingRatesAreSensitivity: true, selectionPeriod: 'validation-only', untouchedTest: true }, fundingScenarios, testReturns: test };
}

/**
 * Replays the feasibility investigation's held-out margin/liquidation stress.
 * This is deliberately a disclosed path model, not a venue liquidation engine.
 */
export function hedgeLiquidationStress(input: {
  rows: HedgeReturnRow[];
  beta: number;
  leverage: number;
  annualFundingRate: number;
  maintenanceFraction?: number;
}) {
  const absBeta = Math.abs(input.beta);
  const leverage = Math.max(1, Number(input.leverage));
  const maintenanceFraction = input.maintenanceFraction ?? 0.03;
  const initialMargin = absBeta / leverage;
  let equity = initialMargin;
  let assetWealth = 1;
  let turnover = 0;
  let fundingPaid = 0;
  let fees = absBeta * 0.001;
  const initialFee = fees;
  let liquidation: { day: string; testIndex: number; marginEquityPerInitialDollar: number; maintenancePerInitialDollar: number; proxyReturn: number } | null = null;
  for (let index = 0; index < input.rows.length; index += 1) {
    const row = input.rows[index];
    const notional = absBeta * assetWealth;
    const pnl = -input.beta * assetWealth * row.proxyReturn;
    const fee = absBeta * assetWealth * Math.abs(row.proxyReturn) * 0.0005;
    const funding = notional * input.annualFundingRate / 365;
    equity += pnl - fee - funding;
    fees += fee;
    fundingPaid += funding;
    turnover += absBeta * assetWealth * Math.abs(row.proxyReturn);
    assetWealth *= 1 + row.assetReturn;
    const currentNotional = absBeta * assetWealth;
    if (equity <= currentNotional * maintenanceFraction) {
      liquidation = { day: new Date(row.timestamp).toISOString().slice(0, 10), testIndex: index, marginEquityPerInitialDollar: equity, maintenancePerInitialDollar: currentNotional * maintenanceFraction, proxyReturn: row.proxyReturn };
      break;
    }
  }
  if (!liquidation) equity -= absBeta * assetWealth * 0.0005;
  return {
    leverage,
    annualFundingRateAssumption: input.annualFundingRate,
    startingMarginPer1UsdSpot: initialMargin,
    maintenanceFractionAssumption: maintenanceFraction,
    liquidated: Boolean(liquidation),
    liquidation,
    endingMarginEquityPerInitialDollar: liquidation ? null : equity,
    assetWealthBeforeAnyLiquidation: assetWealth,
    estimatedFundingPaidPerInitialDollar: fundingPaid,
    estimatedPerpFeesPerInitialDollar: fees,
    estimatedRebalanceNotionalTurnover: turnover,
    initialAndCloseFeesPerInitialDollar: initialFee + (liquidation ? 0 : absBeta * assetWealth * 0.0005),
  };
}

export function evaluateDecision(inputs: DecisionInputs) {
  const start = BigInt(inputs.startingEquityUsdE12);
  const migration = BigInt(inputs.migrationCostUsdE12);
  const feeDelta = BigInt(inputs.dailyFeeDeltaUsdE12) * BigInt(inputs.horizonDays);
  const hedge = BigInt(inputs.hedgeCostUsdE12);
  const offset = BigInt(inputs.hedgeDownsideOffsetUsdE12);
  const riskFor = (id: string) => BigInt(inputs.riskByAlternativeUsdE12?.[id] ?? '0');
  const riskReductionFor = (id: string) => BigInt(inputs.riskReductionByAlternativeUsdE12?.[id] ?? ((id === 'stay-hedge' || id === 'migrate-hedge') ? offset.toString() : '0'));
  const benefitFor = (id: string, fallback: bigint) => BigInt(inputs.expectedBenefitByAlternativeUsdE12?.[id] ?? fallback.toString());
  const objective = inputs.objective ?? 'risk-adjusted-capital';
  const alternatives = [
    { id: 'stay', label: 'Stay in range', cost: BigInt(inputs.stayCostUsdE12 ?? '0'), benefit: benefitFor('stay', 0n), risk: riskFor('stay'), riskReduction: riskReductionFor('stay'), feasibility: 'observed' },
    { id: 'withdraw', label: 'Withdraw to stablecoin', cost: BigInt(inputs.withdrawCostUsdE12 ?? '0'), benefit: benefitFor('withdraw', 0n), risk: riskFor('withdraw'), riskReduction: riskReductionFor('withdraw'), feasibility: 'paper-ready' },
    { id: 'migrate', label: 'Migrate to candidate pool', cost: migration, benefit: benefitFor('migrate', feeDelta), risk: riskFor('migrate'), riskReduction: riskReductionFor('migrate'), feasibility: 'paper-ready' },
    { id: 'reduce', label: 'Reduce spot exposure', cost: BigInt(inputs.reduceCostUsdE12 ?? '0'), benefit: benefitFor('reduce', 0n), risk: riskFor('reduce'), riskReduction: riskReductionFor('reduce'), feasibility: 'quote-backed' },
    { id: 'stay-hedge', label: 'Stay + proxy hedge', cost: hedge, benefit: benefitFor('stay-hedge', 0n), risk: riskFor('stay-hedge'), riskReduction: riskReductionFor('stay-hedge'), feasibility: 'historical-sensitivity' },
    { id: 'migrate-hedge', label: 'Migrate + proxy hedge', cost: migration + hedge, benefit: benefitFor('migrate-hedge', feeDelta), risk: riskFor('migrate-hedge'), riskReduction: riskReductionFor('migrate-hedge'), feasibility: 'historical-sensitivity' },
  ].map((alternative) => {
    const net = alternative.benefit - alternative.cost;
    const riskAdjustedScore = net - alternative.risk + alternative.riskReduction;
    const objectiveScore = objective === 'risk-adjusted-capital' ? riskAdjustedScore : objective === 'fee-income' ? alternative.benefit - alternative.cost : objective === 'risk-reduction' ? alternative.riskReduction - alternative.cost : alternative.benefit - alternative.cost;
    const { cost, benefit, risk, riskReduction, ...publicAlternative } = alternative;
    return {
      ...publicAlternative,
      costUsd: Number(cost) / Number(USD_SCALE),
      benefitUsd: Number(benefit) / Number(USD_SCALE),
      netChangeUsd: Number(net) / Number(USD_SCALE),
      endingEquityUsd: Number(start + net) / Number(USD_SCALE),
      downsideUsd: Number(risk) / Number(USD_SCALE),
      riskReductionUsd: Number(riskReduction) / Number(USD_SCALE),
      objectiveScoreUsd: Number(objectiveScore) / Number(USD_SCALE),
      breakEvenDays: benefit > 0n ? Number(cost) / Number(BigInt(inputs.dailyFeeDeltaUsdE12) || 1n) : null,
    };
  });
  return { version: 'ledger-v2', assumptions: { horizonDays: inputs.horizonDays, objective, costsInUsd: true, feeForecastIsNotGuaranteed: true, avoidedDownsideIsNotRealizedBenefit: true, riskReductionIsModeledOnly: true }, alternatives };
}

export function createPaperRun(input: { amountUsd: number; quote: { inputMint: string; outputMint: string; outAmount?: string; priceImpactPct?: string | null }; observedAt?: string; executionCostsUsd?: { immediate?: number | null; scheduled?: number | null; liquidityAware?: number | null }; statuses?: { immediate?: string; scheduled?: string; liquidityAware?: string }; policies?: Array<{ id: string; name: string; status: string; requestedRaw: string; filledRaw: string; inventoryStartRaw: string; inventoryEndRaw: string; costUsd: number | null; costStatus: 'observed' | 'unknown'; rejectionReason?: string | null; observationAt?: string }> }) {
  const amount = Math.max(0, Number(input.amountUsd));
  const quoteOut = Number(input.quote.outAmount ?? '0');
  const observedAt = input.observedAt ?? new Date().toISOString();
  const executionCosts = input.executionCostsUsd ?? {};
  const suppliedPolicies = input.policies ?? [
    { id: 'immediate', name: 'Immediate', status: input.statuses?.immediate || (quoteOut ? 'quote-observed-no-fill' : 'unavailable'), requestedRaw: input.quote.inputMint ? '0' : '0', filledRaw: '0', inventoryStartRaw: '0', inventoryEndRaw: '0', costUsd: executionCosts.immediate ?? null, costStatus: executionCosts.immediate === undefined ? 'unknown' as const : 'observed' as const },
    { id: 'scheduled', name: 'Scheduled', status: input.statuses?.scheduled || (quoteOut ? 'quote-observed-no-fill' : 'missing-quote'), requestedRaw: '0', filledRaw: '0', inventoryStartRaw: '0', inventoryEndRaw: '0', costUsd: executionCosts.scheduled ?? null, costStatus: executionCosts.scheduled === undefined ? 'unknown' as const : 'observed' as const },
    { id: 'liquidity-aware', name: 'Liquidity-aware', status: input.statuses?.liquidityAware || (quoteOut ? 'quote-observed-no-fill' : 'no-trade'), requestedRaw: '0', filledRaw: '0', inventoryStartRaw: '0', inventoryEndRaw: '0', costUsd: executionCosts.liquidityAware ?? null, costStatus: executionCosts.liquidityAware === undefined ? 'unknown' as const : 'observed' as const },
  ];
  const policies = suppliedPolicies.map((policy) => {
    const requested = Number(policy.requestedRaw); const filled = Number(policy.filledRaw);
    const completedPct = Number.isFinite(requested) && requested > 0 && Number.isFinite(filled) ? Math.max(0, Math.min(100, filled / requested * 100)) : 0;
    return { ...policy, observationAt: policy.observationAt ?? observedAt, completedPct };
  });
  return { id: `paper_${Date.now().toString(36)}`, mode: 'paper', createdAt: observedAt, intent: input.quote, amountUsd: amount, policies, note: 'Quote-backed forward observations; no pool liquidity was consumed and no fill is claimed.', receiptVersion: 'forward-v1' };
}
