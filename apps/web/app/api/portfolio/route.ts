import { PublicKey } from '@solana/web3.js';
import { NextResponse } from 'next/server';
import { upstreamFetch } from '../../../lib/upstream';
import { readOrcaPositions } from '../../../lib/orca';

export const dynamic = 'force-dynamic';

function validAddress(address: string) {
  try { new PublicKey(address); return true; } catch { return false; }
}

async function rpc(method: string, params: unknown[]) {
  const endpoint = process.env.MAINNET_RPC_URL || (process.env.HELIUS_API_KEY ? `https://mainnet.helius-rpc.com/?api-key=${encodeURIComponent(process.env.HELIUS_API_KEY)}` : null);
  if (!endpoint) throw new Error('HELIUS_API_KEY or MAINNET_RPC_URL is not configured');
  const response = await upstreamFetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), cache: 'no-store' });
  const payload = await response.json() as { result?: unknown; error?: { message?: string } };
  if (!response.ok || payload.error) throw new Error(payload.error?.message || `RPC responded ${response.status}`);
  return payload.result;
}

export async function GET(request: Request) {
  const address = new URL(request.url).searchParams.get('address') || '';
  if (!address) return NextResponse.json({ mode: 'exploration', status: 'awaiting_address', message: 'Enter a public Solana address to read account state.' });
  if (!validAddress(address)) return NextResponse.json({ mode: 'exploration', status: 'invalid_address', message: 'The address failed Solana public-key validation.' }, { status: 400 });
  try {
    const [balance, tokenAccounts] = await Promise.all([
      rpc('getBalance', [address, { commitment: 'confirmed' }]) as Promise<{ value: number; context: { slot: number } }>,
      rpc('getTokenAccountsByOwner', [address, { programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' }, { encoding: 'jsonParsed', commitment: 'confirmed' }]) as Promise<{ value: Array<{ pubkey: string; account: { data: { parsed: { info: { mint: string; tokenAmount: { amount: string; decimals: number; uiAmountString: string } } } } } }>; context: { slot: number } }>,
    ]);
    const tokens = tokenAccounts.value.slice(0, 40).map((item) => ({ account: item.pubkey, mint: item.account.data.parsed.info.mint, rawUnits: item.account.data.parsed.info.tokenAmount.amount, decimals: item.account.data.parsed.info.tokenAmount.decimals, uiAmount: item.account.data.parsed.info.tokenAmount.uiAmountString }));
    const orca = await readOrcaPositions(address).catch((error) => ({ status: 'blocked', reason: String(error).slice(0, 180), positions: [] }));
    return NextResponse.json({ mode: 'live-intelligence', status: 'ok', address, source: 'Helius Solana RPC + Orca Whirlpools SDK', observedAt: new Date().toISOString(), slot: Math.min(balance.context.slot, tokenAccounts.context.slot, (orca as { observedSlot?: number }).observedSlot || Number.MAX_SAFE_INTEGER), solLamports: balance.value, sol: balance.value / 1e9, tokens, positions: { orca, perpetuals: { status: 'not-scanned', note: 'Perpetual subaccount discovery is not inferred from token balances.' } }, privacy: 'Public chain state only; no signing authority implied.' });
  } catch (error) {
    return NextResponse.json({ mode: 'exploration', status: 'provider_unavailable', address, source: 'Helius Solana RPC', message: 'The public account read could not be completed. No balances were inferred.', detail: process.env.NODE_ENV === 'development' ? String(error) : undefined }, { status: 200 });
  }
}
