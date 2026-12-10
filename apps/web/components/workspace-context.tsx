'use client';

import { createContext, useContext, useEffect, useMemo, useState } from 'react';

export type Asset = { id: string; symbol: string; name: string; priceUsd: number | null; change24h: number | null };
export type Pool = { address: string; name: string; reserveUsd: number | null; volumeUsd24h: number | null; feePercent: number | null; baseSymbol?: string | null; quoteSymbol?: string | null; baseMint?: string | null; quoteMint?: string | null };
export type Market = { source: string; mode: string; observedAt: string; assets: Asset[]; pools?: Pool[]; selectedPool?: Pool | null; selectedPoolOhlcv?: Array<{ timestamp: number; close: number; volume: number }>; selectedPoolActivity?: { trades?: unknown[]; liquidityEvents?: unknown[]; availability?: { trades?: boolean; liquidityEvents?: boolean } } | null; error?: string; attribution?: string };
export type Quote = { source: string; mode: string; observedAt: string; inputMint: string; outputMint: string; inputAmountRaw: string; outAmountRaw: string; otherAmountThresholdRaw: string; priceImpactPct: string | number | null; validity: string };
export type Alternative = { id: string; label: string; costUsd: number; benefitUsd: number; netChangeUsd: number; endingEquityUsd: number; downsideUsd: number; riskReductionUsd?: number; objectiveScoreUsd?: number; feasibility: string; breakEvenDays: number | null };
export type Decision = {
  id: string;
  createdAt: string;
  result: { alternatives: Alternative[]; assumptions?: Record<string, unknown> };
  objective: string;
  mode: string;
  inputs?: { startingEquityUsd: number; tradeNotionalUsd: number; lpCapitalUsd: number; currentFeePerDayUsd: number; candidateFeePerDayUsd: number; executionCostUsd: number; hedgeCostUsd?: number; hedgeDownsideOffsetUsd?: number; feeDataStatus?: string; quote?: Quote };
  evidence?: {
    selectedPool?: Pool;
    candidatePool?: Pool;
    hedge?: {
      selectedAsset: string | null;
      analyses?: Array<{ id: string; result: { trainOnlyFit: { beta: number | null; correlation: number | null }; validation?: { assetMaxDrawdown: number; hedgedMaxDrawdown: number; drawdownReduction: number; candidateEligible: boolean }; unseenTest: { assetMaxDrawdown: number; hedgedMaxDrawdown: number; drawdownReduction: number } } }>;
      liquidationScenarios?: Array<{ liquidated: boolean }>;
    };
  };
  receiptId?: string;
};
export type PaperRun = { id: string; createdAt: string; amountUsd: number; policies: Array<{ id: string; name: string; status: string; completedPct: number; costUsd: number | null; observationAt?: string }>; note: string; receiptId?: string; observed?: { coingecko?: { solPriceUsd?: number; pool?: Pool | null }; jupiter?: Quote } };

type WorkspaceContextValue = {
  market: Market;
  quote: Quote | null;
  decision: Decision | null;
  runs: PaperRun[];
  portfolio: any;
  address: string;
  notice: string;
  error: string;
  busy: boolean;
  sessionReady: boolean;
  setAddress: (value: string) => void;
  setNotice: (value: string) => void;
  refreshData: () => Promise<void>;
  connectWallet: () => Promise<void>;
  readPortfolio: () => Promise<void>;
  createDecision: (input: { startingEquityUsd: number; lpCapitalUsd: number; tradeNotionalUsd: number; horizonDays: number; objective: string }) => Promise<Decision | null>;
  runPaperExperiment: (amountUsd: number) => Promise<PaperRun | null>;
  refreshActivity: () => Promise<Array<{ id: string; mode: string; created_at: string; payload: string }>>;
};

const fallbackMarket: Market = { source: 'CoinGecko', mode: 'degraded', observedAt: new Date(0).toISOString(), assets: [{ id: 'solana', symbol: 'SOL', name: 'Solana', priceUsd: null, change24h: null }, { id: 'usd-coin', symbol: 'USDC', name: 'USD Coin', priceUsd: 1, change24h: 0 }] };
const backendUrl = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');
const endpoint = (localPath: string, workerPath: string) => backendUrl ? `${backendUrl}${workerPath}` : localPath;

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [market, setMarket] = useState<Market>(fallbackMarket);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [runs, setRuns] = useState<PaperRun[]>([]);
  const [portfolio, setPortfolio] = useState<any>(null);
  const [address, setAddress] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sessionToken, setSessionToken] = useState('');
  const [sessionReady, setSessionReady] = useState(false);

  useEffect(() => {
    try {
      const savedRuns = JSON.parse(window.localStorage.getItem('keel:paper-runs') || '[]') as PaperRun[];
      if (Array.isArray(savedRuns)) setRuns(savedRuns);
      setAddress(window.localStorage.getItem('keel:address') || '');
      setSessionToken(window.localStorage.getItem('keel:workspace-token') || '');
    } catch { /* local persistence is optional */ }
    void refreshData();
  }, []);

  useEffect(() => { if (address) window.localStorage.setItem('keel:address', address); }, [address]);

  useEffect(() => {
    if (!backendUrl || sessionToken) { setSessionReady(Boolean(sessionToken || !backendUrl)); return; }
    void fetch(`${backendUrl}/v1/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'paper-workspace' }) })
      .then((response) => response.ok ? response.json() : null)
      .then((body) => { if (body?.token) { setSessionToken(body.token); window.localStorage.setItem('keel:workspace-token', body.token); } setSessionReady(Boolean(body?.token)); })
      .catch(() => setSessionReady(false));
  }, [sessionToken]);

  async function refreshData() {
    setBusy(true); setError('');
    try {
      const [marketResponse, quoteResponse] = await Promise.all([fetch(endpoint('/api/market', '/v1/markets'), { cache: 'no-store' }), fetch(endpoint('/api/quote?amount=1000000000', '/v1/quotes?amount=1000000000'), { cache: 'no-store' })]);
      const nextMarket = await marketResponse.json() as Market; const nextQuote = await quoteResponse.json() as Quote;
      setMarket(nextMarket); setQuote(nextQuote);
      if (!marketResponse.ok || nextMarket.mode === 'degraded') setError(nextMarket.error || 'Fresh CoinGecko observations are unavailable.');
      else setNotice('Fresh CoinGecko and Jupiter observations received.');
    } catch { setError('Provider refresh failed; data-gated workflows remain paused.'); }
    finally { setBusy(false); }
  }

  async function connectWallet() {
    const provider = (window as Window & { solana?: { connect?: () => Promise<{ publicKey?: { toString(): string } }> } }).solana;
    if (!provider?.connect) { setNotice('No browser wallet was found. Public-address exploration remains available.'); return; }
    try { const result = await provider.connect(); const connected = result.publicKey?.toString() || ''; setAddress(connected); setNotice('Wallet connected for review only. Transactions remain explicit and user-signed.'); if (connected) await readPortfolio(); }
    catch { setNotice('Wallet connection was cancelled.'); }
  }

  async function readPortfolio() {
    if (!address.trim()) { setNotice('Enter a public Solana address first.'); return; }
    setBusy(true);
    try { const response = await fetch(`/api/portfolio?address=${encodeURIComponent(address.trim())}`, { cache: 'no-store' }); setPortfolio(await response.json()); setNotice('Public Solana and Orca state refreshed.'); }
    catch { setError('Account read failed. No balances were inferred.'); }
    finally { setBusy(false); }
  }

  async function createDecision(input: { startingEquityUsd: number; lpCapitalUsd: number; tradeNotionalUsd: number; horizonDays: number; objective: string }) {
    setBusy(true); setError('');
    try { const response = await fetch('/api/decision', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...input, address: address.trim() || undefined, currentPool: market.selectedPool?.address }) }); const body = await response.json() as Decision; if (!response.ok) throw new Error('decision failed'); setDecision(body); setNotice('Decision receipt created from one capital and observation context.'); return body; }
    catch { setError('Decision could not be created from fresh observations.'); return null; }
    finally { setBusy(false); }
  }

  async function runPaperExperiment(amountUsd: number) {
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/experiment', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ amountUsd, poolAddress: market.selectedPool?.address, quote: quote ? { inputMint: quote.inputMint, outputMint: quote.outputMint, inputAmountRaw: quote.inputAmountRaw } : undefined }) });
      const run = await response.json() as PaperRun; if (!response.ok) throw new Error('experiment failed');
      const nextRuns = [run, ...runs].slice(0, 25); setRuns(nextRuns); window.localStorage.setItem('keel:paper-runs', JSON.stringify(nextRuns));
      if (backendUrl && sessionToken) { await fetch(`${backendUrl}/v1/experiments`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${sessionToken}` }, body: JSON.stringify({ id: run.id, receiptId: run.receiptId, payload: JSON.stringify(run) }) }); }
      setNotice('Forward paper receipt recorded with independent policy accounting.'); return run;
    } catch { setError('Paper experiment failed before a receipt was recorded.'); return null; }
    finally { setBusy(false); }
  }

  async function refreshActivity() {
    if (!backendUrl || !sessionToken) return [];
    const response = await fetch(`${backendUrl}/v1/activity`, { headers: { authorization: `Bearer ${sessionToken}` }, cache: 'no-store' });
    if (!response.ok) return [];
    const body = await response.json() as { entries?: Array<{ id: string; mode: string; created_at: string; payload: string }> };
    return body.entries || [];
  }

  // These action functions intentionally close over the current workspace state; sessionToken is a dependency so persistence never uses an older workspace.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const value = useMemo(() => ({ market, quote, decision, runs, portfolio, address, notice, error, busy, sessionReady, setAddress, setNotice, refreshData, connectWallet, readPortfolio, createDecision, runPaperExperiment, refreshActivity }), [market, quote, decision, runs, portfolio, address, notice, error, busy, sessionReady, sessionToken]);
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace() {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return value;
}

export function formatUsd(value: number | null | undefined, digits = 2) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: digits }).format(value);
}

export function timeLabel(iso: string | undefined) {
  if (!iso || iso === new Date(0).toISOString()) return 'waiting for observation';
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
