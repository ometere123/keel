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
  migrationCostUsdE12: string | null;
  dailyFeeDeltaUsdE12: string | null;
  hedgeCostUsdE12: string | null;
  hedgeDownsideOffsetUsdE12: string | null;
  horizonDays: number;
  objective?: 'risk-adjusted-capital' | 'fee-income' | 'liquidity-release' | 'risk-reduction';
  stayCostUsdE12?: string | null;
  withdrawCostUsdE12?: string | null;
  reduceCostUsdE12?: string | null;
  riskByAlternativeUsdE12?: Record<string, string | null>;
  riskReductionByAlternativeUsdE12?: Record<string, string | null>;
  liquidityReleaseByAlternativeUsdE12?: Record<string, string | null>;
  expectedBenefitByAlternativeUsdE12?: Record<string, string | null>;
  costByAlternativeUsdE12?: Record<string, string | null>;
  costStatusByAlternative?: Record<string, 'observed' | 'modeled' | 'zero' | 'unknown'>;
  benefitStatusByAlternative?: Record<string, 'observed' | 'modeled' | 'zero' | 'unknown'>;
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
  const detailed = valueTokenLotsDetailed(lots, pricesByMint);
  if (detailed.unknownComponents.length) throw new Error(`unknown fee or reward quantity for ${detailed.unknownComponents.map((item) => `${item.mint}:${item.component}`).join(',')}`);
  return BigInt(detailed.valueUsdE12);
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
  unrealizedPnlUsdE12?: string | null;
  fundingOwedUsdE12?: string | null;
  unsettledFeesUsdE12?: string | null;
}): bigint {
  const detailed = perpetualEquityDetailedUsdE12(input);
  if (detailed.unknownFields.length) throw new Error(`perpetual equity is incomplete: ${detailed.unknownFields.join(',')}`);
  return BigInt(detailed.equityUsdE12 as string);
}

export function perpetualEquityDetailedUsdE12(input: {
  collateralUsdE12: string;
  unrealizedPnlUsdE12?: string | null;
  fundingOwedUsdE12?: string | null;
  unsettledFeesUsdE12?: string | null;
}) {
  const unknownFields = (['unrealizedPnlUsdE12', 'fundingOwedUsdE12', 'unsettledFeesUsdE12'] as const).filter((field) => input[field] === null || input[field] === undefined);
  if (unknownFields.length) return { equityUsdE12: null, status: 'insufficient-evidence' as const, unknownFields: [...unknownFields] };
  const equity = BigInt(input.collateralUsdE12) + BigInt(input.unrealizedPnlUsdE12 as string) - BigInt(input.fundingOwedUsdE12 as string) - BigInt(input.unsettledFeesUsdE12 as string);
  return { equityUsdE12: equity.toString(), status: 'complete' as const, unknownFields: [] as string[] };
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
  realizedPnlUsdE12?: string | null;
  executionCostUsdE12?: string | null;
  fundingPaidUsdE12?: string | null;
  withdrawalCostUsdE12?: string | null;
  migrationCostUsdE12?: string | null;
}) {
  const detailed = evaluateScenarioDetailed(input);
  if (detailed.status !== 'complete') throw new Error(`scenario has unknown financial inputs: ${detailed.unknownFields.join(',')}`);
  return { name: input.name, startingEquityUsdE12: input.startingEquityUsdE12, realizedPnlUsdE12: detailed.realizedPnlUsdE12 as string, itemizedCostsUsdE12: detailed.itemizedCostsUsdE12 as string, endingEquityUsdE12: detailed.endingEquityUsdE12 as string };
}

export function evaluateScenarioDetailed(input: {
  name: string;
  startingEquityUsdE12: string;
  realizedPnlUsdE12?: string | null;
  executionCostUsdE12?: string | null;
  fundingPaidUsdE12?: string | null;
  withdrawalCostUsdE12?: string | null;
  migrationCostUsdE12?: string | null;
}) {
  const fields = ['realizedPnlUsdE12', 'executionCostUsdE12', 'fundingPaidUsdE12', 'withdrawalCostUsdE12', 'migrationCostUsdE12'] as const;
  const unknownFields = fields.filter((field) => input[field] === null || input[field] === undefined);
  if (unknownFields.length) return { name: input.name, status: 'insufficient-evidence' as const, unknownFields: [...unknownFields], realizedPnlUsdE12: null, itemizedCostsUsdE12: null, endingEquityUsdE12: null };
  const realized = BigInt(input.realizedPnlUsdE12 as string);
  const costs = BigInt(input.executionCostUsdE12 as string) + BigInt(input.fundingPaidUsdE12 as string) + BigInt(input.withdrawalCostUsdE12 as string) + BigInt(input.migrationCostUsdE12 as string);
  const ending = BigInt(input.startingEquityUsdE12) + realized - costs;
  return { name: input.name, status: 'complete' as const, unknownFields: [] as string[], realizedPnlUsdE12: realized.toString(), itemizedCostsUsdE12: costs.toString(), endingEquityUsdE12: ending.toString() };
}

export function compareLpWithHold(input: {
  initialDeposits: Array<{ mint: string; decimals: number; raw: string }>;
  currentPosition: TokenLot[];
  collectedFees: Array<{ mint: string; decimals: number; raw: string }>;
  pricesByMint: Record<string, string | number>;
  networkCostsUsdE12?: string | null;
}) {
  const hold = valueTokenLotsDetailed(input.initialDeposits.map((x) => ({ ...x, principalRaw: x.raw, feeStatus: 'zero' as const, rewardStatus: 'zero' as const })), input.pricesByMint);
  const current = valueTokenLotsDetailed(input.currentPosition, input.pricesByMint);
  const fees = valueTokenLotsDetailed(input.collectedFees.map((x) => ({ ...x, principalRaw: x.raw, feeStatus: 'zero' as const, rewardStatus: 'zero' as const })), input.pricesByMint);
  const holdValue = BigInt(hold.valueUsdE12); const currentValue = BigInt(current.valueUsdE12); const feesValue = BigInt(fees.valueUsdE12);
  const gross = currentValue + feesValue - holdValue;
  const network = input.networkCostsUsdE12 === null || input.networkCostsUsdE12 === undefined ? null : BigInt(input.networkCostsUsdE12);
  return { holdValueUsdE12: hold.valueUsdE12, currentLpUsdE12: current.valueUsdE12, alreadyCollectedFeesUsdE12: fees.valueUsdE12, lpVsHoldGrossUsdE12: gross.toString(), networkCostsUsdE12: network?.toString() || null, lpVsHoldAfterNetworkCostsUsdE12: network === null ? null : (gross - network).toString(), unknownComponents: [...current.unknownComponents, ...fees.unknownComponents], status: current.unknownComponents.length || fees.unknownComponents.length ? 'partial-unknown-fees-or-rewards' : network === null ? 'partial-unknown-network-cost' : 'complete' };
}

export function poolFeeCapacityUsdE12(pool: ObservedPool) {
  if (pool.volumeUsd24h === null || pool.feePercent === null || !Number.isFinite(pool.volumeUsd24h) || !Number.isFinite(pool.feePercent)) return null;
  return decimalToScaled(pool.volumeUsd24h * pool.feePercent / 100);
}

export function executionCostUsdE12(input: { notionalUsd: number; priceImpactPct?: number | null; routeFeeUsd?: number | null; networkFeeUsd?: number | null }) {
  if (input.priceImpactPct === null || input.priceImpactPct === undefined || input.routeFeeUsd === null || input.routeFeeUsd === undefined || input.networkFeeUsd === null || input.networkFeeUsd === undefined) throw new Error('execution cost component is unknown');
  if (!Number.isFinite(input.notionalUsd) || input.notionalUsd < 0) throw new Error('notional must be a non-negative finite number');
  const impact = Math.max(0, Number(input.priceImpactPct)) / 100 * input.notionalUsd;
  const route = Math.max(0, Number(input.routeFeeUsd));
  const network = Math.max(0, Number(input.networkFeeUsd));
  return decimalToScaled(impact + route + network);
}

export function executionCostDetailedUsdE12(input: { notionalUsd: number; priceImpactPct?: number | null; routeFeeUsd?: number | null; networkFeeUsd?: number | null }) {
  if (input.priceImpactPct === null || input.priceImpactPct === undefined || input.routeFeeUsd === null || input.routeFeeUsd === undefined || input.networkFeeUsd === null || input.networkFeeUsd === undefined) return { costUsdE12: null, status: 'unknown' as const, components: { priceImpactUsd: input.priceImpactPct === null || input.priceImpactPct === undefined ? null : Math.max(0, input.priceImpactPct) / 100 * Math.max(0, input.notionalUsd), routeFeeUsd: input.routeFeeUsd ?? null, networkFeeUsd: input.networkFeeUsd ?? null } };
  return { costUsdE12: executionCostUsdE12(input).toString(), status: 'observed' as const, components: { priceImpactUsd: Math.max(0, input.priceImpactPct) / 100 * Math.max(0, input.notionalUsd), routeFeeUsd: input.routeFeeUsd, networkFeeUsd: input.networkFeeUsd } };
}

export type CapitalMovementHurdleInput = {
  transitionCostUsdE12: string | null;
  ongoingCostUsdE12?: string | null;
  expectedIncrementalBenefitUsdE12: string | null;
  expectedIncrementalBenefitPerDayUsdE12?: string | null;
  horizonDays: number;
};

export function capitalMovementHurdle(input: CapitalMovementHurdleInput) {
  const unknownFields: string[] = [];
  if (input.transitionCostUsdE12 === null || input.transitionCostUsdE12 === undefined) unknownFields.push('transitionCostUsdE12');
  if (input.ongoingCostUsdE12 === null || input.ongoingCostUsdE12 === undefined) unknownFields.push('ongoingCostUsdE12');
  if (input.expectedIncrementalBenefitUsdE12 === null || input.expectedIncrementalBenefitUsdE12 === undefined) unknownFields.push('expectedIncrementalBenefitUsdE12');
  if (unknownFields.length) return { status: 'insufficient-evidence' as const, unknownFields, requiredBenefitUsdE12: null, netBenefitUsdE12: null, breakEvenDays: null, rejectionReason: 'A material transition, ongoing cost or benefit observation is unavailable.' };
  if (!Number.isInteger(input.horizonDays) || input.horizonDays <= 0) throw new Error('horizonDays must be a positive integer');
  const transition = BigInt(input.transitionCostUsdE12 as string);
  const ongoing = BigInt(input.ongoingCostUsdE12 as string);
  const benefit = BigInt(input.expectedIncrementalBenefitUsdE12 as string);
  if (transition < 0n || ongoing < 0n) throw new Error('movement costs cannot be negative');
  const required = transition + ongoing;
  const net = benefit - required;
  const daily = input.expectedIncrementalBenefitPerDayUsdE12 === null || input.expectedIncrementalBenefitPerDayUsdE12 === undefined ? null : BigInt(input.expectedIncrementalBenefitPerDayUsdE12);
  const breakEvenDays = daily !== null && daily > 0n ? Number((required + daily - 1n) / daily) : null;
  return { status: net >= 0n ? 'eligible' as const : 'reject' as const, unknownFields: [] as string[], requiredBenefitUsdE12: required.toString(), netBenefitUsdE12: net.toString(), breakEvenDays, rejectionReason: net >= 0n ? null : 'Expected incremental benefit does not overcome the capital movement hurdle.' };
}

export type CapitalFrontierAlternative = {
  id: string;
  label: string;
  action: 'stay' | 'increase' | 'reduce' | 'withdraw' | 'rerange' | 'migrate' | 'hedge';
  startingInventoryByMint: Record<string, string>;
  allocationBps: number;
  expectedBenefitUsdE12: string | null;
  transitionCostUsdE12: string | null;
  ongoingCostUsdE12: string | null;
  downsideUsdE12: string | null;
  riskReductionUsdE12: string | null;
  liquidityReleaseUsdE12: string | null;
  collateralRequiredUsdE12?: string | null;
  expectedBenefitPerDayUsdE12?: string | null;
  evidenceStatus: 'observed' | 'modeled' | 'zero' | 'unknown';
};

export function evaluateCapitalFrontier(input: {
  startingCapitalUsdE12: string;
  startingInventoryByMint: Record<string, string>;
  horizonDays: number;
  objective: 'risk-adjusted-capital' | 'fee-income' | 'liquidity-release' | 'risk-reduction';
  maxDownsideUsdE12?: string | null;
  alternatives: CapitalFrontierAlternative[];
}) {
  if (!Number.isInteger(input.horizonDays) || input.horizonDays <= 0) throw new Error('horizonDays must be a positive integer');
  const openingCapital = BigInt(input.startingCapitalUsdE12);
  const openingInventory = JSON.stringify(Object.fromEntries(Object.entries(input.startingInventoryByMint).sort(([a], [b]) => a.localeCompare(b))));
  const maxDownside = input.maxDownsideUsdE12 === null || input.maxDownsideUsdE12 === undefined ? null : BigInt(input.maxDownsideUsdE12);
  const seen = new Set<string>();
  const evaluated = input.alternatives.map((alternative) => {
    if (seen.has(alternative.id)) throw new Error(`duplicate frontier alternative: ${alternative.id}`);
    seen.add(alternative.id);
    if (!Number.isInteger(alternative.allocationBps) || alternative.allocationBps < 0 || alternative.allocationBps > 10_000) throw new Error(`allocation out of range: ${alternative.id}`);
    const sameInventory = JSON.stringify(Object.fromEntries(Object.entries(alternative.startingInventoryByMint).sort(([a], [b]) => a.localeCompare(b)))) === openingInventory;
    const unknownFields: string[] = [];
    if (!sameInventory) unknownFields.push('startingInventoryByMint');
    for (const field of ['expectedBenefitUsdE12', 'transitionCostUsdE12', 'ongoingCostUsdE12', 'downsideUsdE12', 'riskReductionUsdE12', 'liquidityReleaseUsdE12'] as const) if (alternative[field] === null || alternative[field] === undefined) unknownFields.push(field);
    const collateral = alternative.collateralRequiredUsdE12 === null || alternative.collateralRequiredUsdE12 === undefined ? 0n : BigInt(alternative.collateralRequiredUsdE12);
    if (collateral > openingCapital) unknownFields.push('collateral-capacity');
    const hurdle = unknownFields.length ? null : capitalMovementHurdle({ transitionCostUsdE12: alternative.transitionCostUsdE12, ongoingCostUsdE12: alternative.ongoingCostUsdE12, expectedIncrementalBenefitUsdE12: alternative.expectedBenefitUsdE12, expectedIncrementalBenefitPerDayUsdE12: alternative.expectedBenefitPerDayUsdE12 ?? null, horizonDays: input.horizonDays });
    const transition = alternative.transitionCostUsdE12 === null || alternative.transitionCostUsdE12 === undefined ? null : BigInt(alternative.transitionCostUsdE12);
    const ongoing = alternative.ongoingCostUsdE12 === null || alternative.ongoingCostUsdE12 === undefined ? null : BigInt(alternative.ongoingCostUsdE12);
    const benefit = alternative.expectedBenefitUsdE12 === null || alternative.expectedBenefitUsdE12 === undefined ? null : BigInt(alternative.expectedBenefitUsdE12);
    const downside = alternative.downsideUsdE12 === null || alternative.downsideUsdE12 === undefined ? null : BigInt(alternative.downsideUsdE12);
    if (transition !== null && transition < 0n) throw new Error(`negative transition cost: ${alternative.id}`);
    if (ongoing !== null && ongoing < 0n) throw new Error(`negative ongoing cost: ${alternative.id}`);
    const net = benefit === null || transition === null || ongoing === null ? null : benefit - transition - ongoing;
    const residual = transition === null ? null : openingCapital - transition - collateral;
    const constraintRejected = residual !== null && residual < 0n || maxDownside !== null && downside !== null && downside > maxDownside;
    const status = unknownFields.length ? 'insufficient-evidence' as const : constraintRejected ? 'reject' as const : hurdle?.status === 'reject' ? 'reject' as const : 'eligible' as const;
    const score = status !== 'eligible' || net === null || downside === null || alternative.riskReductionUsdE12 === null || alternative.liquidityReleaseUsdE12 === null ? null : (() => {
      const riskReduction = BigInt(alternative.riskReductionUsdE12);
      const release = BigInt(alternative.liquidityReleaseUsdE12);
      if (input.objective === 'fee-income') return net;
      if (input.objective === 'liquidity-release') return release - (transition as bigint) - (ongoing as bigint);
      if (input.objective === 'risk-reduction') return riskReduction - (transition as bigint) - (ongoing as bigint);
      return net - downside + riskReduction;
    })();
    return { ...alternative, status, unknownFields, hurdle, netBenefitUsdE12: net?.toString() ?? null, residualCapitalUsdE12: residual?.toString() ?? null, objectiveScoreUsdE12: score?.toString() ?? null, dominatedBy: [] as string[] };
  });
  for (const candidate of evaluated) {
    if (candidate.status !== 'eligible' || candidate.objectiveScoreUsdE12 === null) continue;
    for (const other of evaluated) {
      if (other.id === candidate.id || other.status !== 'eligible' || other.netBenefitUsdE12 === null || other.downsideUsdE12 === null || other.liquidityReleaseUsdE12 === null) continue;
      const betterOrEqual = BigInt(other.netBenefitUsdE12) >= BigInt(candidate.netBenefitUsdE12 as string) && BigInt(other.downsideUsdE12) <= BigInt(candidate.downsideUsdE12 as string) && BigInt(other.liquidityReleaseUsdE12) >= BigInt(candidate.liquidityReleaseUsdE12 as string);
      const strictlyBetter = BigInt(other.netBenefitUsdE12) > BigInt(candidate.netBenefitUsdE12 as string) || BigInt(other.downsideUsdE12) < BigInt(candidate.downsideUsdE12 as string) || BigInt(other.liquidityReleaseUsdE12) > BigInt(candidate.liquidityReleaseUsdE12 as string);
      if (betterOrEqual && strictlyBetter) candidate.dominatedBy.push(other.id);
    }
  }
  const frontier = evaluated.filter((alternative) => alternative.status === 'eligible' && alternative.objectiveScoreUsdE12 !== null && alternative.dominatedBy.length === 0).sort((a, b) => Number(BigInt(b.objectiveScoreUsdE12 as string) - BigInt(a.objectiveScoreUsdE12 as string))).map((alternative) => alternative.id);
  const selectedId = frontier[0] || null;
  return { version: 'frontier-v1', objective: input.objective, startingCapitalUsdE12: input.startingCapitalUsdE12, startingInventoryByMint: input.startingInventoryByMint, horizonDays: input.horizonDays, frontier, selectedId, alternatives: evaluated };
}

export type ExecutionCapacityQuote = {
  quoteId?: string;
  inputMint: string;
  outputMint: string;
  inputAmountRaw: string;
  outputAmountRaw: string | null;
  notionalUsd: number | null;
  observedAt: string;
  priceImpactPct: number | null;
  routeFeeUsd: number | null;
  networkFeeUsd: number | null;
};

export function buildExecutionCapacityCurve(input: { inputMint: string; outputMint: string; quotes: ExecutionCapacityQuote[] }) {
  const seenAmounts = new Set<string>();
  const points = input.quotes.map((quote) => {
    if (quote.inputMint !== input.inputMint || quote.outputMint !== input.outputMint) throw new Error('capacity curve mint mismatch');
    if (seenAmounts.has(quote.inputAmountRaw)) throw new Error('capacity curve reused input amount');
    seenAmounts.add(quote.inputAmountRaw);
    raw(quote.inputAmountRaw);
    const output = quote.outputAmountRaw === null ? null : raw(quote.outputAmountRaw);
    const cost = quote.notionalUsd === null ? { costUsdE12: null, status: 'unknown' as const } : executionCostDetailedUsdE12({ notionalUsd: quote.notionalUsd, priceImpactPct: quote.priceImpactPct, routeFeeUsd: quote.routeFeeUsd, networkFeeUsd: quote.networkFeeUsd });
    return { quoteId: quote.quoteId || null, inputAmountRaw: quote.inputAmountRaw, outputAmountRaw: output?.toString() ?? null, observedAt: quote.observedAt, outputPerInput: output === null ? null : Number(output) / Number(raw(quote.inputAmountRaw)), costUsdE12: cost.costUsdE12, costStatus: cost.status, executable: output !== null && output > 0n, validity: output === null ? 'insufficient-evidence' as const : 'quote-only' as const };
  }).sort((a, b) => Number(BigInt(a.inputAmountRaw) - BigInt(b.inputAmountRaw)));
  return { version: 'capacity-v1', inputMint: input.inputMint, outputMint: input.outputMint, points, sourceClass: 'size-specific quote observations; no fills claimed' as const };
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
  const optional = (value: string | null | undefined) => value === null || value === undefined ? null : BigInt(value);
  const addOptional = (left: bigint | null, right: bigint | null) => left === null || right === null ? null : left + right;
  const migration = optional(inputs.migrationCostUsdE12);
  const feeDelta = inputs.dailyFeeDeltaUsdE12 === null ? null : BigInt(inputs.dailyFeeDeltaUsdE12) * BigInt(inputs.horizonDays);
  const hedge = optional(inputs.hedgeCostUsdE12);
  const offset = optional(inputs.hedgeDownsideOffsetUsdE12);
  const riskFor = (id: string) => inputs.riskByAlternativeUsdE12 && Object.prototype.hasOwnProperty.call(inputs.riskByAlternativeUsdE12, id) ? optional(inputs.riskByAlternativeUsdE12[id]) : null;
  const riskReductionFor = (id: string) => inputs.riskReductionByAlternativeUsdE12 && Object.prototype.hasOwnProperty.call(inputs.riskReductionByAlternativeUsdE12, id) ? optional(inputs.riskReductionByAlternativeUsdE12[id]) : ((id === 'stay-hedge' || id === 'migrate-hedge') && offset !== null ? offset : null);
  const benefitFor = (id: string, fallback: bigint | null) => inputs.expectedBenefitByAlternativeUsdE12 && Object.prototype.hasOwnProperty.call(inputs.expectedBenefitByAlternativeUsdE12, id) ? optional(inputs.expectedBenefitByAlternativeUsdE12[id]) : fallback;
  const costFor = (id: string, fallback: bigint | null) => inputs.costByAlternativeUsdE12 && Object.prototype.hasOwnProperty.call(inputs.costByAlternativeUsdE12, id) ? optional(inputs.costByAlternativeUsdE12[id]) : fallback;
  const costStatusFor = (id: string, value: bigint | null) => inputs.costStatusByAlternative?.[id] || (value === null ? 'unknown' : value === 0n ? 'zero' : 'observed');
  const benefitStatusFor = (id: string, value: bigint | null) => inputs.benefitStatusByAlternative?.[id] || (value === null ? 'unknown' : value === 0n ? 'zero' : 'observed');
  const liquidityReleaseFor = (id: string) => inputs.liquidityReleaseByAlternativeUsdE12 && Object.prototype.hasOwnProperty.call(inputs.liquidityReleaseByAlternativeUsdE12, id) ? optional(inputs.liquidityReleaseByAlternativeUsdE12[id]) : null;
  const objective = inputs.objective ?? 'risk-adjusted-capital';
  const alternatives = [
    { id: 'stay', label: 'Stay in range', cost: costFor('stay', optional(inputs.stayCostUsdE12 ?? '0')), benefit: benefitFor('stay', 0n), risk: riskFor('stay'), riskReduction: riskReductionFor('stay'), liquidityRelease: liquidityReleaseFor('stay'), feasibility: 'observed' },
    { id: 'withdraw', label: 'Withdraw to stablecoin', cost: costFor('withdraw', optional(inputs.withdrawCostUsdE12)), benefit: benefitFor('withdraw', 0n), risk: riskFor('withdraw'), riskReduction: riskReductionFor('withdraw'), liquidityRelease: liquidityReleaseFor('withdraw'), feasibility: 'paper-ready' },
    { id: 'migrate', label: 'Migrate to candidate pool', cost: costFor('migrate', migration), benefit: benefitFor('migrate', feeDelta), risk: riskFor('migrate'), riskReduction: riskReductionFor('migrate'), liquidityRelease: liquidityReleaseFor('migrate'), feasibility: 'paper-ready' },
    { id: 'reduce', label: 'Reduce spot exposure', cost: costFor('reduce', optional(inputs.reduceCostUsdE12)), benefit: benefitFor('reduce', 0n), risk: riskFor('reduce'), riskReduction: riskReductionFor('reduce'), liquidityRelease: liquidityReleaseFor('reduce'), feasibility: 'quote-backed' },
    { id: 'stay-hedge', label: 'Stay + proxy hedge', cost: costFor('stay-hedge', hedge), benefit: benefitFor('stay-hedge', 0n), risk: riskFor('stay-hedge'), riskReduction: riskReductionFor('stay-hedge'), liquidityRelease: liquidityReleaseFor('stay-hedge'), feasibility: 'historical-sensitivity' },
    { id: 'migrate-hedge', label: 'Migrate + proxy hedge', cost: costFor('migrate-hedge', addOptional(migration, hedge)), benefit: benefitFor('migrate-hedge', feeDelta), risk: riskFor('migrate-hedge'), riskReduction: riskReductionFor('migrate-hedge'), liquidityRelease: liquidityReleaseFor('migrate-hedge'), feasibility: 'historical-sensitivity' },
  ].map((alternative) => {
    const net = alternative.benefit === null || alternative.cost === null ? null : alternative.benefit - alternative.cost;
    const riskAdjustedScore = net === null || alternative.risk === null || alternative.riskReduction === null ? null : net - alternative.risk + alternative.riskReduction;
    const objectiveScore = objective === 'risk-adjusted-capital' ? riskAdjustedScore : objective === 'fee-income' ? net : objective === 'risk-reduction' ? alternative.cost === null || alternative.riskReduction === null ? null : alternative.riskReduction - alternative.cost : alternative.cost === null || alternative.liquidityRelease === null ? null : alternative.liquidityRelease - alternative.cost;
    const { cost, benefit, risk, riskReduction, liquidityRelease, ...publicAlternative } = alternative;
    return {
      ...publicAlternative,
      costUsd: cost === null ? null : Number(cost) / Number(USD_SCALE),
      costStatus: costStatusFor(alternative.id, cost),
      benefitUsd: benefit === null ? null : Number(benefit) / Number(USD_SCALE),
      benefitStatus: benefitStatusFor(alternative.id, benefit),
      netChangeUsd: net === null ? null : Number(net) / Number(USD_SCALE),
      endingEquityUsd: net === null ? null : Number(start + net) / Number(USD_SCALE),
      downsideUsd: risk === null ? null : Number(risk) / Number(USD_SCALE),
      riskReductionUsd: riskReduction === null ? null : Number(riskReduction) / Number(USD_SCALE),
      liquidityReleaseUsd: liquidityRelease === null ? null : Number(liquidityRelease) / Number(USD_SCALE),
      objectiveScoreUsd: objectiveScore === null ? null : Number(objectiveScore) / Number(USD_SCALE),
      breakEvenDays: benefit !== null && benefit > 0n && cost !== null && inputs.dailyFeeDeltaUsdE12 !== null ? Number(cost) / Number(BigInt(inputs.dailyFeeDeltaUsdE12) || 1n) : null,
    };
  });
  return { version: 'ledger-v3', assumptions: { horizonDays: inputs.horizonDays, objective, costsInUsd: true, feeForecastIsNotGuaranteed: true, avoidedDownsideIsNotRealizedBenefit: true, riskReductionIsModeledOnly: true, unknownsNeverCoercedToZero: true, liquidityReleaseIsObjectiveOnly: true }, alternatives };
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

export type ForwardObservation = {
  streamId: string;
  sequence: number;
  observedAt: string;
  inputMint: string;
  outputMint: string;
  inputAmountRaw: string;
  outputAmountRaw: string | null;
  priceImpactPct: number | null;
  routeFeeUsdE12: string | null;
  networkFeeUsdE12: string | null;
  quoteDigest?: string | null;
  reserveUsd?: number | null;
  volumeUsd24h?: number | null;
};

export type ForwardPolicyId = 'immediate' | 'scheduled' | 'liquidity-aware';

export type ForwardPolicyState = {
  id: ForwardPolicyId;
  status: 'waiting' | 'modeled-fill' | 'deadline-expired' | 'rejected';
  inventoryStartInputRaw: string;
  inventoryEndInputRaw: string;
  inventoryStartOutputRaw: string;
  inventoryEndOutputRaw: string;
  requestedInputRaw: string;
  filledInputRaw: string;
  filledOutputRaw: string;
  residualInputRaw: string;
  completionPct: number;
  modeledFill: boolean;
  costUsdE12: string | null;
  costStatus: 'observed' | 'unknown' | 'zero';
  fillObservationSequence: number | null;
  fillObservationAt: string | null;
  rejectionReason: string | null;
  outcome?: {
    status: 'evaluated' | 'unknown';
    grossEndingEquityUsdE12: string | null;
    endingEquityUsdE12: string | null;
    modeledChangeUsdE12: string | null;
    unknowns: string[];
    markedAt: string;
  };
};

export type ForwardExperimentState = {
  receiptVersion: 'keel-forward-v3';
  id: string;
  streamId: string;
  startedAt: string;
  scheduledAt: string;
  deadlineAt: string;
  requestedNotionalUsdE12: string;
  requestedInputRaw: string;
  inputMint: string;
  outputMint: string;
  inputDecimals: number;
  outputDecimals: number;
  observations: ForwardObservation[];
  policies: ForwardPolicyState[];
  finalOutcomeAt: string | null;
  finalOutcomePricesByMint: Record<string, string | number> | null;
  lifecycleStatus: 'awaiting-observation' | 'awaiting-later-observation' | 'deadline-reached' | 'outcome-evaluated';
};

function isoMs(value: string) {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) throw new Error(`invalid timestamp: ${value}`);
  return time;
}

function raw(value: string) {
  if (!/^\d+$/.test(value)) throw new Error(`invalid raw amount: ${value}`);
  return BigInt(value);
}

function observationCost(observation: ForwardObservation, notionalUsdE12: string) {
  if (observation.priceImpactPct === null || observation.routeFeeUsdE12 === null || observation.networkFeeUsdE12 === null) return { costUsdE12: null, costStatus: 'unknown' as const };
  const impact = BigInt(notionalUsdE12) * BigInt(Math.round(Math.max(0, observation.priceImpactPct) * 1_000_000)) / 100_000_000n;
  return { costUsdE12: (impact + BigInt(observation.routeFeeUsdE12) + BigInt(observation.networkFeeUsdE12)).toString(), costStatus: 'observed' as const };
}

function freshPolicy(id: ForwardPolicyId, requestedInputRaw: string): ForwardPolicyState {
  return { id, status: 'waiting', inventoryStartInputRaw: requestedInputRaw, inventoryEndInputRaw: requestedInputRaw, inventoryStartOutputRaw: '0', inventoryEndOutputRaw: '0', requestedInputRaw, filledInputRaw: '0', filledOutputRaw: '0', residualInputRaw: requestedInputRaw, completionPct: 0, modeledFill: false, costUsdE12: '0', costStatus: 'zero', fillObservationSequence: null, fillObservationAt: null, rejectionReason: null };
}

export function createForwardExperiment(input: {
  id: string;
  streamId?: string;
  startedAt: string;
  scheduledAt?: string;
  deadlineAt: string;
  requestedNotionalUsdE12: string;
  requestedInputRaw: string;
  inputMint: string;
  outputMint: string;
  inputDecimals: number;
  outputDecimals: number;
}): ForwardExperimentState {
  isoMs(input.startedAt); isoMs(input.deadlineAt); isoMs(input.scheduledAt || input.startedAt);
  if (isoMs(input.deadlineAt) <= isoMs(input.startedAt)) throw new Error('deadline must be after start');
  raw(input.requestedInputRaw);
  if (BigInt(input.requestedInputRaw) <= 0n) throw new Error('requested input must be positive');
  if (!Number.isInteger(input.inputDecimals) || !Number.isInteger(input.outputDecimals) || input.inputDecimals < 0 || input.outputDecimals < 0) throw new Error('token decimals are required');
  return { receiptVersion: 'keel-forward-v3', id: input.id, streamId: input.streamId || `stream_${input.id}`, startedAt: input.startedAt, scheduledAt: input.scheduledAt || new Date(isoMs(input.startedAt) + 60_000).toISOString(), deadlineAt: input.deadlineAt, requestedNotionalUsdE12: input.requestedNotionalUsdE12, requestedInputRaw: input.requestedInputRaw, inputMint: input.inputMint, outputMint: input.outputMint, inputDecimals: input.inputDecimals, outputDecimals: input.outputDecimals, observations: [], policies: [freshPolicy('immediate', input.requestedInputRaw), freshPolicy('scheduled', input.requestedInputRaw), freshPolicy('liquidity-aware', input.requestedInputRaw)], finalOutcomeAt: null, finalOutcomePricesByMint: null, lifecycleStatus: 'awaiting-observation' };
}

function updatePolicyFromObservation(state: ForwardExperimentState, policy: ForwardPolicyState, observation: ForwardObservation) {
  if (policy.status !== 'waiting') return policy;
  const firstObservation = state.observations.length === 0;
  const laterObservation = state.observations.length > 0;
  const scheduledReady = isoMs(observation.observedAt) >= isoMs(state.scheduledAt);
  const liquidityReady = observation.reserveUsd !== null && observation.reserveUsd !== undefined && Number.isFinite(observation.reserveUsd) && observation.reserveUsd >= Number(state.requestedNotionalUsdE12) / Number(USD_SCALE) * 1.05;
  const eligible = policy.id === 'immediate' ? firstObservation : policy.id === 'scheduled' ? laterObservation && scheduledReady : laterObservation && scheduledReady && liquidityReady;
  if (!eligible) {
    if (isoMs(observation.observedAt) >= isoMs(state.deadlineAt)) return { ...policy, status: 'deadline-expired' as const, rejectionReason: policy.id === 'liquidity-aware' && !liquidityReady ? 'Liquidity gate never passed before deadline.' : 'No eligible observation arrived before deadline.', residualInputRaw: policy.requestedInputRaw };
    return policy;
  }
  const output = observation.outputAmountRaw === null ? 0n : raw(observation.outputAmountRaw);
  if (output <= 0n) return { ...policy, rejectionReason: 'Observation did not contain a positive executable output amount.' };
  const cost = observationCost(observation, state.requestedNotionalUsdE12);
  return { ...policy, status: 'modeled-fill' as const, inventoryEndInputRaw: '0', inventoryEndOutputRaw: output.toString(), filledInputRaw: policy.requestedInputRaw, filledOutputRaw: output.toString(), residualInputRaw: '0', completionPct: 100, modeledFill: true, costUsdE12: cost.costUsdE12, costStatus: cost.costStatus, fillObservationSequence: observation.sequence, fillObservationAt: observation.observedAt, rejectionReason: null };
}

export function appendForwardObservation(state: ForwardExperimentState, observation: ForwardObservation): ForwardExperimentState {
  if (observation.streamId !== state.streamId) throw new Error('observation stream mismatch');
  if (observation.sequence !== state.observations.length) throw new Error('observation sequence must be contiguous');
  if (observation.inputMint !== state.inputMint || observation.outputMint !== state.outputMint) throw new Error('observation mint mismatch');
  if (observation.inputAmountRaw !== state.requestedInputRaw) throw new Error('quote amount does not match requested paper notional');
  const observedAt = isoMs(observation.observedAt);
  if (observedAt < isoMs(state.startedAt)) throw new Error('observation predates experiment');
  const previous = state.observations.at(-1);
  if (previous && observedAt <= isoMs(previous.observedAt)) throw new Error('observation timestamps must increase');
  const observations = [...state.observations, observation];
  const next = { ...state, observations, policies: state.policies.map((policy) => updatePolicyFromObservation(state, policy, observation)) };
  const deadlineReached = observedAt >= isoMs(state.deadlineAt);
  const allTerminal = next.policies.every((policy) => policy.status !== 'waiting');
  return { ...next, lifecycleStatus: allTerminal || deadlineReached ? 'deadline-reached' : observations.length > 1 ? 'awaiting-later-observation' : 'awaiting-later-observation' };
}

export function recordForwardOutcome(state: ForwardExperimentState, input: { markedAt: string; pricesByMint: Record<string, string | number> }): ForwardExperimentState {
  const markedAtMs = isoMs(input.markedAt);
  const last = state.observations.at(-1);
  if (!last || markedAtMs <= isoMs(last.observedAt)) throw new Error('outcome requires a later observation');
  const inputPrice = input.pricesByMint[state.inputMint]; const outputPrice = input.pricesByMint[state.outputMint];
  const unknownPrice = inputPrice === undefined || outputPrice === undefined;
  const policies = state.policies.map((policy) => {
    const unknowns: string[] = [];
    if (unknownPrice) unknowns.push('missing-final-market-price');
    if (policy.costStatus === 'unknown') unknowns.push('missing-execution-cost');
    const gross = unknownPrice ? null : tokenValueUsdE12(policy.inventoryEndInputRaw, state.inputDecimals, inputPrice as string | number) + tokenValueUsdE12(policy.inventoryEndOutputRaw, state.outputDecimals, outputPrice as string | number);
    const ending = gross === null || policy.costUsdE12 === null ? null : gross - BigInt(policy.costUsdE12);
    const opening = unknownPrice ? null : tokenValueUsdE12(policy.inventoryStartInputRaw, state.inputDecimals, inputPrice as string | number);
    return { ...policy, outcome: { status: unknowns.length ? 'unknown' as const : 'evaluated' as const, grossEndingEquityUsdE12: gross?.toString() || null, endingEquityUsdE12: ending?.toString() || null, modeledChangeUsdE12: ending === null || opening === null ? null : (ending - opening).toString(), unknowns, markedAt: input.markedAt } };
  });
  return { ...state, policies, finalOutcomeAt: input.markedAt, finalOutcomePricesByMint: { ...input.pricesByMint }, lifecycleStatus: 'outcome-evaluated' };
}

export function replayForwardExperiment(state: ForwardExperimentState) {
  let replayed = createForwardExperiment({ id: state.id, streamId: state.streamId, startedAt: state.startedAt, scheduledAt: state.scheduledAt, deadlineAt: state.deadlineAt, requestedNotionalUsdE12: state.requestedNotionalUsdE12, requestedInputRaw: state.requestedInputRaw, inputMint: state.inputMint, outputMint: state.outputMint, inputDecimals: state.inputDecimals, outputDecimals: state.outputDecimals });
  for (const observation of state.observations) replayed = appendForwardObservation(replayed, observation);
  if (state.finalOutcomeAt && state.finalOutcomePricesByMint) replayed = recordForwardOutcome(replayed, { markedAt: state.finalOutcomeAt, pricesByMint: state.finalOutcomePricesByMint });
  return replayed;
}
