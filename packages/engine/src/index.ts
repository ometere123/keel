export const USD_SCALE = 1_000_000_000_000n;

export type TokenLot = {
  mint: string;
  decimals: number;
  principalRaw: string;
  uncollectedFeeRaw?: string;
  unclaimedRewardRaw?: string;
};

export type DecisionInputs = {
  startingEquityUsdE12: string;
  migrationCostUsdE12: string;
  dailyFeeDeltaUsdE12: string;
  hedgeCostUsdE12: string;
  hedgeDownsideOffsetUsdE12: string;
  horizonDays: number;
  stayCostUsdE12?: string;
  withdrawCostUsdE12?: string;
  reduceCostUsdE12?: string;
  riskByAlternativeUsdE12?: Record<string, string>;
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
  const hold = valueTokenLots(input.initialDeposits.map((x) => ({ ...x, principalRaw: x.raw })), input.pricesByMint);
  const current = valueTokenLots(input.currentPosition, input.pricesByMint);
  const fees = valueTokenLots(input.collectedFees.map((x) => ({ ...x, principalRaw: x.raw })), input.pricesByMint);
  const network = BigInt(input.networkCostsUsdE12 ?? '0');
  return { holdValueUsdE12: hold.toString(), currentLpUsdE12: current.toString(), alreadyCollectedFeesUsdE12: fees.toString(), lpVsHoldGrossUsdE12: (current + fees - hold).toString(), networkCostsUsdE12: network.toString(), lpVsHoldAfterNetworkCostsUsdE12: (current + fees - hold - network).toString() };
}

export function poolFeeCapacityUsdE12(pool: ObservedPool) {
  if (pool.volumeUsd24h === null || pool.feePercent === null || !Number.isFinite(pool.volumeUsd24h) || !Number.isFinite(pool.feePercent)) return null;
  return decimalToScaled(pool.volumeUsd24h * pool.feePercent / 100);
}

export function executionCostUsdE12(input: { notionalUsd: number; priceImpactBps?: number | null; routeFeeUsd?: number | null; networkFeeUsd?: number | null }) {
  const impact = Math.max(0, Number(input.priceImpactBps ?? 0)) / 10000 * Math.max(0, input.notionalUsd);
  const route = Math.max(0, Number(input.routeFeeUsd ?? 0));
  const network = Math.max(0, Number(input.networkFeeUsd ?? 0));
  return decimalToScaled(impact + route + network);
}

type HedgeRow = { timestamp: number; assetUsd: number; proxyUsd: number };
export type HedgeReturnRow = { timestamp: number; assetReturn: number; proxyReturn: number };

export function fitOutOfSampleProxyHedge(series: HedgeRow[], options: { trainFraction?: number; roundTripFeeBps?: number; annualFundingRates?: number[] } = {}) {
  const rows = series.filter((x) => Number.isFinite(x.timestamp) && x.assetUsd > 0 && x.proxyUsd > 0).sort((a, b) => a.timestamp - b.timestamp).reduce<HedgeRow[]>((acc, row) => {
    const previous = acc.at(-1);
    if (!previous) return [row];
    const days = (row.timestamp - previous.timestamp) / 86400000;
    if (days > 2) return acc;
    return [...acc, row];
  }, []);
  const returns = rows.slice(1).map((row, index) => ({ timestamp: row.timestamp, assetReturn: row.assetUsd / rows[index].assetUsd - 1, proxyReturn: row.proxyUsd / rows[index].proxyUsd - 1 })).filter((x) => Number.isFinite(x.assetReturn) && Number.isFinite(x.proxyReturn));
  const split = Math.max(1, Math.floor(returns.length * (options.trainFraction ?? 0.7)));
  const train = returns.slice(0, split);
  const test = returns.slice(split);
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  const proxyMean = mean(train.map((x) => x.proxyReturn));
  const assetMean = mean(train.map((x) => x.assetReturn));
  const covariance = mean(train.map((x) => (x.assetReturn - assetMean) * (x.proxyReturn - proxyMean)));
  const proxyVariance = mean(train.map((x) => (x.proxyReturn - proxyMean) ** 2));
  const assetVariance = mean(train.map((x) => (x.assetReturn - assetMean) ** 2));
  const beta = proxyVariance ? covariance / proxyVariance : 0;
  const correlation = proxyVariance && assetVariance ? covariance / Math.sqrt(proxyVariance * assetVariance) : null;
  const compounded = (values: number[]) => values.reduce((total, value) => total * (1 + value), 1) - 1;
  const maxDrawdown = (values: number[]) => { let value = 1; let peak = 1; let drawdown = 0; for (const change of values) { value *= 1 + change; peak = Math.max(peak, value); drawdown = Math.min(drawdown, value / peak - 1); } return drawdown; };
  const hedgeReturns = test.map((x) => x.assetReturn - beta * x.proxyReturn);
  const turnover = test.reduce((sum, x) => sum + Math.abs(beta) * Math.abs(x.proxyReturn), 0);
  const roundTripFee = (options.roundTripFeeBps ?? 20) / 10000 + turnover * 0.0005;
  const fundingScenarios = (options.annualFundingRates ?? [-0.08, 0, 0.08, 0.2]).map((annualRate) => ({ annualRate, hedgedNetReturn: compounded(hedgeReturns) - roundTripFee - Math.abs(beta) * annualRate * test.length / 365, unhedgedNetReturn: compounded(test.map((x) => x.assetReturn)) - (options.roundTripFeeBps ?? 20) / 10000 }));
  return { status: test.length >= 30 ? 'PASS_OUT_OF_SAMPLE' : 'PARTIAL_SHORT_WINDOW', proxy: 'SOL', coverage: { rowCount: rows.length, returnCount: returns.length, trainCount: train.length, testCount: test.length, trainFraction: options.trainFraction ?? 0.7 }, trainOnlyFit: { beta, correlation }, unseenTest: { assetCumulativeReturn: compounded(test.map((x) => x.assetReturn)), hedgedCumulativeReturn: compounded(hedgeReturns), assetMaxDrawdown: maxDrawdown(test.map((x) => x.assetReturn)), hedgedMaxDrawdown: maxDrawdown(hedgeReturns), dailyNotionalTurnoverFraction: turnover }, costModel: { roundTripFeeBps: options.roundTripFeeBps ?? 20, fundingRatesAreSensitivity: true }, fundingScenarios, testReturns: test };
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
  const alternatives = [
    { id: 'stay', label: 'Stay in range', cost: BigInt(inputs.stayCostUsdE12 ?? '0'), benefit: 0n, risk: riskFor('stay'), feasibility: 'observed' },
    { id: 'withdraw', label: 'Withdraw to stablecoin', cost: BigInt(inputs.withdrawCostUsdE12 ?? '0'), benefit: 0n, risk: riskFor('withdraw'), feasibility: 'paper-ready' },
    { id: 'migrate', label: 'Migrate to candidate pool', cost: migration, benefit: feeDelta, risk: riskFor('migrate'), feasibility: 'paper-ready' },
    { id: 'reduce', label: 'Reduce spot exposure', cost: BigInt(inputs.reduceCostUsdE12 ?? '0'), benefit: 0n, risk: riskFor('reduce'), feasibility: 'quote-backed' },
    { id: 'stay-hedge', label: 'Stay + proxy hedge', cost: hedge, benefit: offset, risk: riskFor('stay-hedge'), feasibility: 'historical-sensitivity' },
    { id: 'migrate-hedge', label: 'Migrate + proxy hedge', cost: migration + hedge, benefit: feeDelta + offset, risk: riskFor('migrate-hedge'), feasibility: 'historical-sensitivity' },
  ].map((alternative) => {
    const net = alternative.benefit - alternative.cost;
    const { cost, benefit, risk, ...publicAlternative } = alternative;
    return {
      ...publicAlternative,
      costUsd: Number(cost) / Number(USD_SCALE),
      benefitUsd: Number(benefit) / Number(USD_SCALE),
      netChangeUsd: Number(net) / Number(USD_SCALE),
      endingEquityUsd: Number(start + net) / Number(USD_SCALE),
      downsideUsd: Number(risk) / Number(USD_SCALE),
      breakEvenDays: benefit > 0n ? Number(cost) / Number(BigInt(inputs.dailyFeeDeltaUsdE12) || 1n) : null,
    };
  });
  return { version: 'ledger-v1', assumptions: { horizonDays: inputs.horizonDays, costsInUsd: true, feeForecastIsNotGuaranteed: true }, alternatives };
}

export function createPaperRun(input: { amountUsd: number; quote: { inputMint: string; outputMint: string; outAmount?: string; priceImpactPct?: string | null }; observedAt?: string; executionCostsUsd?: { immediate?: number; scheduled?: number; liquidityAware?: number }; statuses?: { immediate?: string; scheduled?: string; liquidityAware?: string } }) {
  const amount = Math.max(0, Number(input.amountUsd));
  const quoteOut = Number(input.quote.outAmount ?? '0');
  const observedAt = input.observedAt ?? new Date().toISOString();
  const executionCosts = input.executionCostsUsd ?? {};
  const policies = [
    { id: 'immediate', name: 'Immediate', status: input.statuses?.immediate || (quoteOut ? 'quote-observed' : 'unavailable'), completedPct: quoteOut ? 100 : 0, costUsd: executionCosts.immediate ?? 0 },
    { id: 'scheduled', name: 'Scheduled', status: input.statuses?.scheduled || (quoteOut ? 'quote-observed' : 'missing-quote'), completedPct: quoteOut ? 100 : 0, costUsd: executionCosts.scheduled ?? 0 },
    { id: 'liquidity-aware', name: 'Liquidity-aware', status: input.statuses?.liquidityAware || (quoteOut ? 'quote-observed' : 'no-trade'), completedPct: quoteOut ? 100 : 0, costUsd: executionCosts.liquidityAware ?? 0 },
  ];
  return { id: `paper_${Date.now().toString(36)}`, mode: 'paper', createdAt: observedAt, intent: input.quote, amountUsd: amount, policies, note: 'Quote-backed forward observations; no pool liquidity was consumed and no fill is claimed.' };
}
