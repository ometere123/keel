import { NextResponse } from 'next/server';
import { upstreamFetch } from '../../../lib/upstream';

export const dynamic = 'force-dynamic';

const SOL = 'So11111111111111111111111111111111111111112';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const inputMint = url.searchParams.get('inputMint') || SOL;
  const outputMint = url.searchParams.get('outputMint') || USDC;
  const amount = url.searchParams.get('amount') || '1000000000';
  const baseUrl = process.env.JUPITER_SWAP_BASE_URL || 'https://api.jup.ag/swap/v2';
  const apiKey = process.env.JUPITER_API_KEY;
  const headers: HeadersInit = { accept: 'application/json', 'user-agent': 'KEEL-Capital-Decision-Lab/0.1' };
  if (apiKey) headers['x-api-key'] = apiKey;

  try {
    const upstream = await upstreamFetch(`${baseUrl}/order?inputMint=${encodeURIComponent(inputMint)}&outputMint=${encodeURIComponent(outputMint)}&amount=${encodeURIComponent(amount)}`, { headers, cache: 'no-store' });
    const payload = await upstream.json() as Record<string, unknown>;
    if (!upstream.ok) throw new Error(`Jupiter responded ${upstream.status}`);
    return NextResponse.json({ source: 'Jupiter Swap V2', mode: 'quote-only', observedAt: new Date().toISOString(), inputMint, outputMint, inputAmountRaw: String(payload.inAmount ?? amount), outAmountRaw: String(payload.outAmount ?? ''), otherAmountThresholdRaw: String(payload.otherAmountThreshold ?? ''), priceImpactPct: payload.priceImpactPct ?? null, routePlanCount: Array.isArray(payload.routePlan) ? payload.routePlan.length : null, quoteDigest: `${String(payload.inAmount ?? amount)}:${String(payload.outAmount ?? '')}:${String(payload.otherAmountThreshold ?? '')}`, validity: 'bounded quote; not a fill' });
  } catch (error) {
    return NextResponse.json({ source: 'Jupiter Swap V2', mode: 'unavailable', observedAt: new Date().toISOString(), inputMint, outputMint, inputAmountRaw: amount, outAmountRaw: '', otherAmountThresholdRaw: '', priceImpactPct: null, validity: 'No quote; paper run must remain paused for this observation.', error: process.env.NODE_ENV === 'development' ? String(error) : 'Jupiter quote unavailable' }, { status: 200 });
  }
}
