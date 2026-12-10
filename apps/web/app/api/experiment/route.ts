import { NextResponse } from 'next/server';
import { appendForwardObservation, createForwardExperiment, decimalToScaled, recordForwardOutcome, type ForwardExperimentState, type ForwardObservation } from '../../../../../packages/engine/src/index';
import { fetchJupiterQuote, fetchPoolActivity, fetchPoolDiscovery, fetchPoolOhlcv, fetchSimplePrices, choosePool, rawUnitsForUsd } from '../../../lib/intelligence';

export const dynamic = 'force-dynamic';
export const maxDuration = 45;

const SOL = 'So11111111111111111111111111111111111111112';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

type ExperimentBody = {
  action?: 'start' | 'observe' | 'outcome';
  amountUsd?: number | string;
  poolAddress?: string;
  quote?: { inputMint?: string; outputMint?: string; inputAmountRaw?: string };
  state?: ForwardExperimentState;
};

function positiveMoney(value: unknown) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('amountUsd must be positive');
  return amount;
}

function routeFeeUsdE12(quote: Awaited<ReturnType<typeof fetchJupiterQuote>>, solPriceUsd: number) {
  let total = 0n;
  for (const fee of quote.routePlan) {
    if (!fee.feeAmountRaw || !fee.feeMint) return null;
    if (fee.feeMint === SOL) total += decimalToScaled(Number(fee.feeAmountRaw) / 1e9 * solPriceUsd);
    else if (fee.feeMint === USDC) total += decimalToScaled(Number(fee.feeAmountRaw) / 1e6);
    else return null;
  }
  return total.toString();
}

function asPolicies(state: ForwardExperimentState) {
  return state.policies.map((policy) => ({
    ...policy,
    completedPct: policy.completionPct,
    costUsd: policy.costUsdE12 === null ? null : Number(policy.costUsdE12) / 1e12,
  }));
}

async function freshObservation(input: { state: ForwardExperimentState; solPriceUsd: number; poolAddress?: string }) {
  const quote = await fetchJupiterQuote(input.state.inputMint, input.state.outputMint, input.state.requestedInputRaw);
  if (quote.inputAmountRaw !== input.state.requestedInputRaw) throw new Error('provider returned a quote for a different raw input amount');
  const pools = await fetchPoolDiscovery('pools');
  const pool = choosePool(pools, input.poolAddress);
  const [ohlcv, activity] = pool ? await Promise.all([fetchPoolOhlcv(pool.address, 30).catch(() => []), fetchPoolActivity(pool.address).catch(() => null)]) : [[], null];
  const observedAt = new Date().toISOString();
  const observation: ForwardObservation = {
    streamId: input.state.streamId,
    sequence: input.state.observations.length,
    observedAt,
    inputMint: input.state.inputMint,
    outputMint: input.state.outputMint,
    inputAmountRaw: quote.inputAmountRaw,
    outputAmountRaw: quote.outAmountRaw || null,
    priceImpactPct: quote.priceImpactPct === null ? null : Number(quote.priceImpactPct),
    routeFeeUsdE12: routeFeeUsdE12(quote, input.solPriceUsd),
    networkFeeUsdE12: null,
    quoteDigest: `${quote.inputAmountRaw}:${quote.outAmountRaw}:${quote.otherAmountThresholdRaw}`,
    reserveUsd: pool?.reserveUsd ?? null,
    volumeUsd24h: pool?.volumeUsd24h ?? null,
  };
  return { quote, observation, pool, ohlcv, activity };
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as ExperimentBody;
    const action = body.action || 'start';
    if (action === 'start') {
      const amountUsd = positiveMoney(body.amountUsd);
      const [sol] = await fetchSimplePrices(['solana']);
      if (!sol?.priceUsd) throw new Error('CoinGecko SOL price unavailable');
      const inputAmountRaw = rawUnitsForUsd(amountUsd, sol.priceUsd, 9);
      const suppliedQuoteMismatch = Boolean(body.quote?.inputAmountRaw && body.quote.inputAmountRaw !== inputAmountRaw);
      const startedAt = new Date().toISOString();
      const state = createForwardExperiment({ id: `paper_${Date.now().toString(36)}`, streamId: `stream_${Date.now().toString(36)}`, startedAt, scheduledAt: new Date(Date.parse(startedAt) + 60_000).toISOString(), deadlineAt: new Date(Date.parse(startedAt) + 10 * 60_000).toISOString(), requestedNotionalUsdE12: decimalToScaled(amountUsd).toString(), requestedInputRaw: inputAmountRaw, inputMint: SOL, outputMint: USDC, inputDecimals: 9, outputDecimals: 6 });
      const fresh = await freshObservation({ state, solPriceUsd: sol.priceUsd, poolAddress: body.poolAddress });
      const next = appendForwardObservation(state, fresh.observation);
      return NextResponse.json({ id: next.id, receiptId: `receipt_${next.id.slice(6)}`, observationStreamId: next.streamId, mode: 'paper', createdAt: next.startedAt, amountUsd, state: next, policies: asPolicies(next), observed: { coingecko: { source: 'CoinGecko', solPriceUsd: sol.priceUsd, observedAt: fresh.observation.observedAt, pool: fresh.pool, ohlcv: fresh.ohlcv, activity: fresh.activity }, jupiter: { ...fresh.quote, validity: 'bounded quote; modeled paper fill only; not a chain fill' } }, assumptions: { policyStream: 'identical-timestamped-observations', fills: 'explicitly-modeled-paper-fills', completion: 'filledInputRaw / requestedInputRaw', quoteAmountRaw: inputAmountRaw, quoteReuseRejected: suppliedQuoteMismatch, networkFee: 'unknown-until-observed' }, persisted: false, persistenceNote: 'Use the Worker /v1/experiments lifecycle contract for private durable persistence and later observations.' });
    }
    if (!body.state) throw new Error('state is required for a later lifecycle action');
    const state = body.state;
    if (action === 'observe') {
      const [sol] = await fetchSimplePrices(['solana']);
      if (!sol?.priceUsd) throw new Error('CoinGecko SOL price unavailable');
      const fresh = await freshObservation({ state, solPriceUsd: sol.priceUsd, poolAddress: body.poolAddress });
      const next = appendForwardObservation(state, fresh.observation);
      return NextResponse.json({ id: next.id, receiptId: `receipt_${next.id.slice(6)}`, observationStreamId: next.streamId, mode: 'paper', createdAt: next.startedAt, state: next, policies: asPolicies(next), observed: { coingecko: { source: 'CoinGecko', pool: fresh.pool, ohlcv: fresh.ohlcv, activity: fresh.activity }, jupiter: fresh.quote }, assumptions: { policyStream: 'identical-timestamped-observations', fills: 'explicitly-modeled-paper-fills', quoteAmountRaw: next.requestedInputRaw } });
    }
    if (action === 'outcome') {
      const [sol] = await fetchSimplePrices(['solana']);
      if (!sol?.priceUsd) throw new Error('CoinGecko SOL price unavailable');
      const markedAt = new Date().toISOString();
      const next = recordForwardOutcome(state, { markedAt, pricesByMint: { [state.inputMint]: sol.priceUsd, [state.outputMint]: 1 } });
      return NextResponse.json({ id: next.id, receiptId: `receipt_${next.id.slice(6)}`, observationStreamId: next.streamId, mode: 'paper', state: next, policies: asPolicies(next), assumptions: { outcome: 'subsequent-market-mark', missingCostsRemainUnknown: true } });
    }
    throw new Error('unsupported experiment action');
  } catch (error) {
    return NextResponse.json({ error: 'Paper experiment could not be advanced.', detail: process.env.NODE_ENV === 'development' ? String(error) : undefined }, { status: 400 });
  }
}
