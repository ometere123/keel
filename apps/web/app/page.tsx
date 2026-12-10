'use client';

import { useEffect, useMemo, useState } from 'react';

type Asset = { id: string; symbol: string; name: string; priceUsd: number | null; change24h: number | null };
type Market = { source: string; mode: string; observedAt: string; assets: Asset[]; error?: string; attribution?: string; selectedPool?: { address: string; name: string; reserveUsd: number | null; volumeUsd24h: number | null; feePercent: number | null } | null };
type Quote = { source: string; mode: string; observedAt: string; inputMint: string; outputMint: string; inputAmountRaw: string; outAmountRaw: string; otherAmountThresholdRaw: string; priceImpactPct: string | number | null; validity: string };
type Decision = { id: string; createdAt: string; result: { alternatives: Alternative[] }; objective: string; mode: string; inputs?: { startingEquityUsd: number; tradeNotionalUsd: number; lpCapitalUsd: number; currentFeePerDayUsd: number; candidateFeePerDayUsd: number; executionCostUsd: number; hedgeCostUsd?: number; hedgeDownsideOffsetUsd?: number; quote?: Quote }; evidence?: { selectedPool?: { name: string; reserveUsd: number | null; volumeUsd24h: number | null; feePercent: number | null }; candidatePool?: { name: string; reserveUsd: number | null; volumeUsd24h: number | null; feePercent: number | null }; hedge?: { selectedAsset: string | null; analyses?: Array<{ id: string; result: { trainOnlyFit: { beta: number | null }; unseenTest: { assetMaxDrawdown: number; hedgedMaxDrawdown: number } } }> } } };
type Alternative = { id: string; label: string; cost: number; benefit: number; risk: number; feasibility: string; netChangeUsd: number; endingEquityUsd: number; downsideUsd: number; breakEvenDays: number | null };
type PaperRun = { id: string; createdAt: string; amountUsd: number; policies: Array<{ id: string; name: string; status: string; completedPct: number; costUsd: number }>; note: string; observed?: { coingecko?: { solPriceUsd?: number; pool?: { name?: string } | null }; jupiter?: Quote } };

const fallbackMarket: Market = {
  source: 'CoinGecko', mode: 'degraded', observedAt: new Date(0).toISOString(),
  assets: [
    { id: 'solana', symbol: 'SOL', name: 'Solana', priceUsd: null, change24h: null },
    { id: 'usd-coin', symbol: 'USDC', name: 'USD Coin', priceUsd: 1, change24h: 0 },
    { id: 'bonk', symbol: 'BONK', name: 'Bonk', priceUsd: null, change24h: null },
    { id: 'raydium', symbol: 'RAY', name: 'Raydium', priceUsd: null, change24h: null },
  ],
};

const navItems = [
  ['overview', 'Overview', '◈'], ['markets', 'Markets', '⌁'], ['positions', 'Positions', '◌'], ['lab', 'Decision Lab', '✦'], ['execution', 'Execution', '↗'], ['risk', 'Risk', '◇'], ['activity', 'Activity', '≡'],
];

const backendUrl = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '');
const endpoint = (localPath: string, workerPath: string) => backendUrl ? `${backendUrl}${workerPath}` : localPath;

function formatUsd(value: number | null | undefined, digits = 2) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: digits }).format(value);
}

function timeLabel(iso: string | undefined) {
  if (!iso || iso === new Date(0).toISOString()) return 'waiting for observation';
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function Home() {
  const [market, setMarket] = useState<Market>(fallbackMarket);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [address, setAddress] = useState('');
  const [portfolio, setPortfolio] = useState<any>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [marketLoading, setMarketLoading] = useState(true);
  const [marketError, setMarketError] = useState('');
  const [intelEnabled, setIntelEnabled] = useState(true);
  const [objective, setObjective] = useState('risk-adjusted-capital');
  const [horizonDays, setHorizonDays] = useState(5);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [runs, setRuns] = useState<PaperRun[]>([]);
  const [selectedAlternative, setSelectedAlternative] = useState('migrate-hedge');
  const [paperAmount, setPaperAmount] = useState(100);
  const [decisionCapital, setDecisionCapital] = useState('');
  const [decisionNotional, setDecisionNotional] = useState('');
  const [decisionLpCapital, setDecisionLpCapital] = useState('');

  const assets = market.assets || [];
  const sol = assets.find((asset) => asset.symbol === 'SOL');
  const usdc = assets.find((asset) => asset.symbol === 'USDC');
  const dataStatus = market.mode === 'live' ? 'LIVE OBSERVATION' : 'DEGRADED / NO FRESH MARK';
  const latestRun = runs[0];

  const selected = useMemo(() => decision?.result.alternatives.find((alternative) => alternative.id === selectedAlternative) || decision?.result.alternatives[0], [decision, selectedAlternative]);

  useEffect(() => {
    void refreshData();
    try {
      const saved = JSON.parse(window.localStorage.getItem('keel:paper-runs') || '[]') as PaperRun[];
      if (Array.isArray(saved)) setRuns(saved);
    } catch { /* local persistence is optional */ }
  }, []);

  async function refreshData() {
    setBusy(true);
    setMarketLoading(true);
    setMarketError('');
    try {
      const [marketResponse, quoteResponse] = await Promise.all([fetch(endpoint('/api/market', '/v1/markets'), { cache: 'no-store' }), fetch(endpoint('/api/quote?amount=1000000000', '/v1/quotes?amount=1000000000'), { cache: 'no-store' })]);
      if (!marketResponse.ok || !quoteResponse.ok) throw new Error('provider response unavailable');
      setMarket(await marketResponse.json());
      setQuote(await quoteResponse.json());
      setNotice('Fresh provider observations received.');
    } catch {
      setMarketError('CoinGecko or Jupiter did not return a fresh observation.');
      setNotice('Provider refresh failed; decisions requiring fresh observations are paused.');
    } finally { setBusy(false); setMarketLoading(false); }
  }

  async function readPortfolio() {
    if (!address.trim()) { setNotice('Enter a public Solana address first.'); return; }
    setBusy(true);
    try {
      const response = await fetch(`/api/portfolio?address=${encodeURIComponent(address.trim())}`, { cache: 'no-store' });
      setPortfolio(await response.json());
      setNotice('Public account state refreshed. No signing authority was requested.');
    } catch { setNotice('Account read failed. No balances were inferred.'); }
    finally { setBusy(false); }
  }

  async function connectWallet() {
    const provider = (window as Window & { solana?: { connect?: () => Promise<{ publicKey?: { toString(): string } }> } }).solana;
    if (!provider?.connect) { setNotice('No Wallet Standard browser wallet was found. Public-address exploration remains available.'); return; }
    try {
      const result = await provider.connect();
      const connectedAddress = result.publicKey?.toString() || '';
      setAddress(connectedAddress);
      setNotice('Wallet connected for review only. Every live transaction remains explicit and user-signed.');
      if (connectedAddress) setTimeout(() => void readPortfolio(), 0);
    } catch { setNotice('Wallet connection was cancelled.'); }
  }

  async function createDecision() {
    if (!intelEnabled) { setNotice('CoinGecko is disabled: decision generation is intentionally degraded.'); return; }
    if (!decisionCapital || !decisionNotional || !decisionLpCapital) { setNotice('Enter total capital, LP capital and trade notional. KEEL will derive the decision from fresh observations.'); return; }
    setBusy(true);
    try {
      const response = await fetch('/api/decision', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ horizonDays, objective, sourceMode: market.mode, startingEquityUsd: Number(decisionCapital), tradeNotionalUsd: Number(decisionNotional), lpCapitalUsd: Number(decisionLpCapital), address: address.trim() || undefined, currentPool: market.selectedPool?.address }) });
      const result = await response.json() as Decision;
      if (!response.ok) throw new Error(result?.objective || 'decision failed');
      setDecision(result);
      setSelectedAlternative('migrate-hedge');
      setNotice('Decision ticket created with one shared ledger and six comparable alternatives.');
    } catch { setNotice('Decision ticket could not be created.'); }
    finally { setBusy(false); }
  }

  async function runPaperExperiment() {
    if (!intelEnabled || !quote || quote.mode === 'unavailable' || !quote.outAmountRaw) { setNotice('A fresh CoinGecko/Jupiter observation is required before a paper run.'); return; }
    setBusy(true);
    try {
      const response = await fetch('/api/experiment', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ amountUsd: paperAmount, poolAddress: market.selectedPool?.address, quote: { inputMint: quote.inputMint, outputMint: quote.outputMint, inputAmountRaw: quote.inputAmountRaw } }) });
      const run = await response.json() as PaperRun;
      if (!response.ok) throw new Error('paper run failed');
      const next = [run, ...runs].slice(0, 10);
      setRuns(next);
      window.localStorage.setItem('keel:paper-runs', JSON.stringify(next));
      let shared = false;
      if (backendUrl) { const sharedResponse = await fetch(`${backendUrl}/v1/experiments`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: run.id, payload: JSON.stringify(run) }) }); shared = sharedResponse.ok; }
      setNotice(shared ? 'Paper run persisted locally and to the shared D1 activity ledger.' : 'Paper run persisted locally. Quotes are modeled observations, not fills.');
    } catch { setNotice('Paper run failed before creating a ledger event.'); }
    finally { setBusy(false); }
  }

  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <main className="shell">
      <aside className="sidebar" aria-label="Primary navigation">
        <div className="brand"><span className="brand-mark">K</span><span><strong>KEEL</strong><small>CAPITAL DECISION LAB</small></span></div>
        <div className="workspace-label">WORKSPACE <span className="live-dot" /> PAPER-01</div>
        <nav>
          {navItems.map(([id, label, icon]) => <button key={id} className={id === 'lab' ? 'nav-item active' : 'nav-item'} onClick={() => scrollTo(id)}><span>{icon}</span>{label}{id === 'lab' && <em>flagship</em>}</button>)}
        </nav>
        <div className="sidebar-bottom">
          <div className="gate-card"><div className="gate-title"><span className="status-dot green" />Paper mode ready</div><p>Live execution is separately gated. No backend signer, custody or unattended order.</p></div>
          <button className="settings-button" onClick={() => setNotice('Paper runs are kept in this browser and mirrored to the configured Worker/D1 activity ledger when available.')}>◒ <span>Workspace settings</span></button>
        </div>
      </aside>

      <section className="content">
        <header className="topbar">
          <div className="mobile-brand"><span className="brand-mark">K</span><strong>KEEL</strong></div>
          <div className="breadcrumbs"><span>CAPITAL WORKSPACE</span><b>/</b><strong>DECISION LAB</strong></div>
          <div className="top-actions"><button className="icon-button" aria-label="Refresh market data" onClick={() => void refreshData()}>{busy ? '◌' : '↻'}</button><button className="connect-button" onClick={() => void connectWallet()}><span className="wallet-glyph">◈</span> Connect wallet</button><span className="avatar">K</span></div>
        </header>

        <div className="mobile-nav">{navItems.slice(0, 6).map(([id, label]) => <button key={id} onClick={() => scrollTo(id)}>{label}</button>)}</div>

        {notice && <div className="notice" role="status"><span>●</span>{notice}<button onClick={() => setNotice('')} aria-label="Dismiss notification">×</button></div>}
        {marketLoading && <div className="loading-state" role="status"><span className="loading-spinner" />Retrieving CoinGecko market intelligence and an executable quote…</div>}
        {!marketLoading && marketError && <div className="error-state" role="alert"><span>!</span><div><b>Fresh observations unavailable</b><small>{marketError} The decision lab is paused until the data gate clears.</small></div><button onClick={() => void refreshData()}>Retry</button></div>}

        <section className="hero" id="overview">
          <div className="hero-copy"><div className="eyebrow"><span className="eyebrow-line" /> UNIFIED CAPITAL CONTROL</div><h1>Make the capital<br /><span>decision</span> before<br />you make the trade.</h1><p>KEEL connects liquidity positions, execution cost and portfolio risk in one auditable ledger. The market signal is CoinGecko. The settlement truth is Solana.</p><div className="hero-actions"><button className="primary-button" onClick={() => scrollTo('lab')}>Open decision lab <span>↗</span></button><button className="quiet-button" onClick={() => scrollTo('markets')}>Explore markets <span>⌁</span></button></div></div>
          <div className="hero-orbit" aria-label="Capital decision illustration"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="orbit-core"><span>KEEL</span><small>capital<br />in motion</small></div><span className="orbit-label label-cg">COINGECKO<br /><b>INTELLIGENCE</b></span><span className="orbit-label label-sol">SOLANA<br /><b>SETTLEMENT</b></span><span className="orbit-label label-ledger">SHARED<br /><b>LEDGER</b></span></div>
        </section>

        <section className="signal-strip"><div><span className="signal-kicker">CURRENT SIGNAL</span><strong>{market.mode === 'live' ? 'Liquidity is observable. Capital is not yet committed.' : 'Market intelligence is waiting for a fresh mark.'}</strong><small>CoinGecko · {timeLabel(market.observedAt)} · {dataStatus}</small></div><div className="signal-actions"><button className={intelEnabled ? 'toggle on' : 'toggle'} onClick={() => setIntelEnabled(!intelEnabled)} aria-pressed={intelEnabled}><span />CoinGecko intelligence</button><span className={`data-quality ${market.mode !== 'live' ? 'stale' : ''}`}><i />{dataStatus}</span></div></section>

        <section className="metrics-grid" aria-label="Portfolio summary">
          <article className="metric-card accent"><div className="metric-top"><span>REFERENCE NAV</span><span className="metric-icon">◈</span></div><strong>{formatUsd(decision?.inputs?.startingEquityUsd)}</strong><div className="metric-foot"><span className="green-text">USER-SUPPLIED PAPER CAPITAL</span><span>same ledger</span></div></article>
          <article className="metric-card"><div className="metric-top"><span>DEPLOYED LP</span><span className="metric-icon">◌</span></div><strong>{formatUsd(decision?.inputs?.lpCapitalUsd)}</strong><div className="metric-foot"><span>POSITION INPUT</span><span className="neutral-text">Orca state if wallet supplied</span></div></article>
          <article className="metric-card"><div className="metric-top"><span>FREE CASH</span><span className="metric-icon">▣</span></div><strong>{formatUsd(decision?.inputs ? decision.inputs.startingEquityUsd - decision.inputs.lpCapitalUsd : null)}</strong><div className="metric-foot"><span>DERIVED BALANCE</span><span className="green-text">from decision ticket</span></div></article>
          <article className="metric-card"><div className="metric-top"><span>QUOTE COST</span><span className="metric-icon">⌁</span></div><strong>{formatUsd(decision?.inputs?.executionCostUsd)}</strong><div className="metric-foot"><span className="amber-text">JUPITER OBSERVATION</span><span>impact + route fees</span></div></article>
        </section>

        <section className="section-block" id="markets"><div className="section-heading"><div><span className="section-number">01</span><div><div className="eyebrow">MARKET INTELLIGENCE</div><h2>Find where capital has an edge.</h2></div></div><div className="source-badge"><span className="source-mark">CG</span><span><b>COINGECKO</b><small>primary intelligence layer</small></span></div></div>
          <div className="market-layout"><div className="market-table-card"><div className="card-heading"><div><h3>Solana watchlist</h3><p>Normalized market observations · pool discovery is research, not executable depth</p></div><button className="text-button" onClick={() => void refreshData()}>Refresh ↻</button></div><div className="market-table"><div className="table-row table-head"><span>ASSET</span><span>REFERENCE PRICE</span><span>24H</span><span>LIQUIDITY CONTEXT</span><span>QUALITY</span></div>{assets.slice(0, 4).map((asset, index) => <div className="table-row" key={asset.id}><span className="asset-cell"><i className={`coin coin-${index}`} /> <b>{asset.symbol}</b><small>{asset.name}</small></span><span className="price-cell">{formatUsd(asset.priceUsd, asset.priceUsd && asset.priceUsd < 0.01 ? 6 : 2)}</span><span className={asset.change24h !== null && asset.change24h >= 0 ? 'positive' : 'negative'}>{asset.change24h === null ? '—' : `${asset.change24h >= 0 ? '+' : ''}${asset.change24h.toFixed(2)}%`}</span><span className="bar-cell"><span className="mini-bars">{[22, 34, 28, 52, 44, 68, 61, 78].map((height, bar) => <i key={bar} style={{ height: `${height + index * 4}%` }} />)}</span><small>{index === 0 ? 'pool activity' : index === 1 ? 'stable quote' : 'long-tail context'}</small></span><span className={market.mode === 'live' ? 'quality live' : 'quality'}><i />{market.mode === 'live' ? 'observed' : 'paused'}</span></div>)}</div><div className="table-footer"><span>{market.attribution || 'CoinGecko market observations'}</span><span>Observed {timeLabel(market.observedAt)} · REST fallback is bounded</span></div></div>
            <div className="insight-card"><div className="insight-head"><span className="insight-icon">✦</span><span className="eyebrow">KEEL FINDING</span><span className="confidence">{market.mode === 'live' ? 'HIGHER CONFIDENCE' : 'WAITING'}</span></div><h3>{market.mode === 'live' ? 'A quote is not a fill.' : 'Fresh data protects the decision.'}</h3><p>{market.mode === 'live' ? 'CoinGecko frames the pool and liquidity context. Jupiter supplies a size-specific route. Only the user wallet and confirmed Solana state can establish execution.' : market.error || 'CoinGecko data is the gate for discovery, benchmarks and risk. Refresh before creating a paper run.'}</p><div className="insight-list"><div><span>DISCOVERY</span><b className="green-text">CoinGecko</b></div><div><span>ROUTING</span><b>Jupiter V2</b></div><div><span>ACCOUNTING</span><b>Solana / Orca</b></div></div><button className="outline-button" onClick={() => scrollTo('lab')}>Carry to decision lab <span>→</span></button></div></div>
        </section>

        <section className="section-block" id="positions"><div className="section-heading"><div><span className="section-number">02</span><div><div className="eyebrow">MOLT / LIQUIDITY POSITION</div><h2>Is this LP still earning its place?</h2></div></div><span className="mode-chip">ORCA WHIRLPOOLS · ACCOUNTING GATED</span></div>
          <div className="position-grid"><article className="position-card featured"><div className="position-card-top"><div><span className="pool-token"><i className="pool-dot" /> {market.selectedPool?.name || 'Observed pool pending'}</span><small>CoinGecko Onchain / GeckoTerminal · pool discovery</small></div><span className="range-state"><i /> OBSERVED</span></div><div className="range-visual"><div className="range-axis"><span>reserve</span><div className="range-track"><i className="range-active" /><b className="range-marker" /></div><span>volume</span></div><div className="range-current">current SOL reference <b>{sol?.priceUsd ? formatUsd(sol.priceUsd) : 'awaiting mark'}</b></div></div><div className="position-stats"><div><span>POOL RESERVE</span><b>{formatUsd(market.selectedPool?.reserveUsd)}</b><small>CoinGecko observed</small></div><div><span>LP CAPITAL</span><b>{formatUsd(decision?.inputs?.lpCapitalUsd)}</b><small>explicit or verified owner state</small></div><div><span>FEE CAPACITY</span><b className="green-text">{formatUsd(decision?.inputs ? decision.inputs.currentFeePerDayUsd * horizonDays : null)}</b><small>gross share estimate · separate</small></div></div><div className="position-warning"><span>i</span><p>KEEL uses observed pool reserve, volume, fee percentage and OHLCV. Exact owner Orca principal, fees and rewards are decoded only when a public wallet address is supplied.</p></div></article><article className="allocation-card"><div className="card-heading"><div><h3>Capital allocation</h3><p>Explicit decision-ticket inputs only.</p></div><span className="mini-label">OBSERVED / PAPER</span></div><div className="allocation-ring"><div className="ring-center"><b>{formatUsd(decision?.inputs?.startingEquityUsd)}</b><small>reference capital</small></div></div><div className="legend"><div><i className="dot-orange" /><span>LP capital</span><b>{formatUsd(decision?.inputs?.lpCapitalUsd)}</b></div><div><i className="dot-blue" /><span>Trade notional</span><b>{formatUsd(decision?.inputs?.tradeNotionalUsd)}</b></div><div><i className="dot-green" /><span>Residual capital</span><b>{formatUsd(decision?.inputs ? decision.inputs.startingEquityUsd - decision.inputs.lpCapitalUsd : null)}</b></div></div><button className="text-button" onClick={() => scrollTo('lab')}>Use in decision ticket →</button></article></div>
        </section>

        <section className="lab-section" id="lab"><div className="lab-heading"><div><div className="eyebrow"><span className="eyebrow-line" /> 03 / THE FLAGSHIP WORKFLOW</div><h2>Capital Decision Lab</h2><p>Same capital. Same scenarios. Six alternatives. One accountable decision.</p></div><span className="lab-stamp">LEDGER<br /><b>v1.0</b></span></div><div className="lab-grid"><div className="lab-controls"><div className="control-heading"><span className="step-number">1</span><div><h3>Frame the decision</h3><p>Every module reads this same ticket.</p></div></div><label>Objective<select value={objective} onChange={(event) => setObjective(event.target.value)}><option value="risk-adjusted-capital">Risk-adjusted capital</option><option value="fee-income">Fee income</option><option value="liquidity-release">Liquidity release</option><option value="risk-reduction">Risk reduction</option></select></label><label>Evaluation horizon<div className="segmented">{[3, 5, 10, 20].map((days) => <button key={days} className={horizonDays === days ? 'selected' : ''} onClick={() => setHorizonDays(days)}>{days}d</button>)}</div></label><div className="decision-inputs"><label>Total capital<input type="number" min="0.01" placeholder="e.g. 10000" value={decisionCapital} onChange={(event) => setDecisionCapital(event.target.value)} /></label><label>LP capital<input type="number" min="0.01" placeholder="e.g. 5000" value={decisionLpCapital} onChange={(event) => setDecisionLpCapital(event.target.value)} /></label><label>Quote notional<input type="number" min="0.01" placeholder="e.g. 250" value={decisionNotional} onChange={(event) => setDecisionNotional(event.target.value)} /></label></div><div className="ticket-source"><div><span className="source-mark small">CG</span><span>Observation source</span></div><b>CoinGecko pools + OHLCV + Solana + Jupiter</b><small>All decision inputs are explicit or observed; no fixture equity or costs are substituted.</small></div><button className="primary-button full" onClick={() => void createDecision()} disabled={busy || !intelEnabled}>Generate comparable alternatives <span>→</span></button>{!intelEnabled && <p className="disabled-note">CoinGecko ablation is active. Re-enable intelligence to create a decision.</p>}</div><div className="lab-results"><div className="results-top"><div><span className="eyebrow">ALTERNATIVES</span><h3>{decision ? 'One ledger, six paths.' : 'Your alternatives will appear here.'}</h3></div>{decision && <span className="decision-id">{decision.id}</span>}</div>{decision ? <><div className="alternative-list">{decision.result.alternatives.map((alternative) => <button key={alternative.id} className={selectedAlternative === alternative.id ? 'alternative selected' : 'alternative'} onClick={() => setSelectedAlternative(alternative.id)}><span className="alternative-radio" /><span className="alternative-main"><b>{alternative.label}</b><small>{alternative.feasibility.replace('-', ' ')} · {alternative.breakEvenDays ? `${alternative.breakEvenDays.toFixed(1)}d fee break-even` : 'no fee-only break-even'}</small></span><span className="alternative-value"><b className={alternative.netChangeUsd >= 0 ? 'positive' : 'negative'}>{alternative.netChangeUsd >= 0 ? '+' : ''}{formatUsd(alternative.netChangeUsd)}</b><small>observed/modelled net</small></span></button>)}</div><div className="selected-detail"><div><span className="eyebrow">SELECTED PATH</span><h4>{selected?.label}</h4></div><div className="detail-metrics"><span><b>{formatUsd(selected?.endingEquityUsd)}</b><small>ending equity</small></span><span><b className="negative">-{formatUsd(selected?.downsideUsd)}</b><small>historical downside</small></span><span><b>{selected?.feasibility}</b><small>execution gate</small></span></div></div></> : <div className="empty-lab"><span>✦</span><p>Enter explicit paper capital and a quote notional. KEEL will retrieve CoinGecko pool discovery, liquidity, OHLCV, historical hedge evidence, Solana position state and a Jupiter quote before ranking alternatives.</p></div>}</div></div></section>

        <section className="section-block" id="execution"><div className="section-heading"><div><span className="section-number">04</span><div><div className="eyebrow">TEMPO / EXECUTION INTELLIGENCE</div><h2>Measure the move before making it.</h2></div></div><span className="mode-chip paper">PAPER EXECUTION · PERSISTENT</span></div><div className="execution-grid"><article className="quote-card"><div className="card-heading"><div><h3>Forward experiment</h3><p>One intent · three policy budgets · no pool liquidity consumed.</p></div><span className="quote-status"><i />{quote?.mode === 'quote-only' ? 'QUOTE READY' : 'WAITING'}</span></div><div className="intent-line"><span className="token-pair"><i className="coin coin-0" /> SOL <b>→</b> <i className="coin coin-1" /> USDC</span><span className="quote-time">{timeLabel(quote?.observedAt)}</span></div><div className="quote-numbers"><div><span>INPUT OBSERVATION</span><b>{quote?.inputAmountRaw ? `${(Number(quote.inputAmountRaw) / 1e9).toFixed(6)} SOL` : '—'}</b><small>Jupiter V2 request</small></div><div><span>OUTPUT OBSERVATION</span><b>{quote?.outAmountRaw ? `${(Number(quote.outAmountRaw) / 1e6).toFixed(2)} USDC` : '—'}</b><small>Jupiter V2 quote</small></div><div><span>PRICE IMPACT</span><b>{quote?.priceImpactPct ? `${quote.priceImpactPct}%` : '—'}</b><small>quote-level only</small></div></div><div className="paper-input"><label>Paper notional <div className="input-wrap"><span>$</span><input type="number" min="1" value={paperAmount} onChange={(event) => setPaperAmount(Number(event.target.value))} /></div></label><button className="primary-button" onClick={() => void runPaperExperiment()} disabled={busy || !quote?.outAmountRaw || !intelEnabled}>Run paper experiment <span>↗</span></button></div><div className="paper-foot"><span>◉ no signing path</span><span>◉ quote ≠ fill</span><span>◉ append-only replay</span></div></article><article className="policy-card"><div className="card-heading"><div><h3>Policy comparison</h3><p>Completion and cost stay separate.</p></div><span className="mini-label">LIVE-INTEL</span></div>{latestRun ? <div className="policy-list">{latestRun.policies.map((policy) => <div className="policy-row" key={policy.id}><div className="policy-name"><span className={`policy-icon ${policy.id}`} /> <b>{policy.name}</b><small>{policy.status}</small></div><div className="policy-bar"><i style={{ width: `${policy.completedPct}%` }} /></div><span className="policy-cost">{formatUsd(policy.costUsd)}<small>cost</small></span></div>)}</div> : <div className="policy-empty"><span>↗</span><p>Run a paper experiment to populate immediate, scheduled and liquidity-aware outcomes from the same observed intent.</p></div>}<div className="policy-note">Scheduled and liquidity-aware outcomes are modeled from contemporaneous observations. No causal ranking is claimed across different market slots.</div></article></div></section>

        <section className="section-block" id="risk"><div className="section-heading"><div><span className="section-number">05</span><div><div className="eyebrow">LEEWARD / PORTFOLIO RISK</div><h2>Know what remains exposed.</h2></div></div><span className="mode-chip warn">PHOENIX · LOCAL TEST GATE</span></div><div className="risk-grid"><article className="exposure-card"><div className="card-heading"><div><h3>Exposure map</h3><p>Held-out CoinGecko history, not a fixed basket.</p></div><span className="beta-chip">β {decision?.evidence?.hedge?.analyses?.[0]?.result.trainOnlyFit.beta?.toFixed(2) || '—'}</span></div><div className="exposure-chart"><div className="chart-grid"><span /><span /><span /><span /></div><div className="exposure-line line-one" /><div className="exposure-line line-two" /><div className="chart-labels"><span>NOW</span><span>+1D</span><span>+3D</span><span>+5D</span></div></div><div className="risk-stats"><div><span>LP HISTORICAL DOWNSIDE</span><b>{formatUsd(decision?.result.alternatives.find((item) => item.id === 'stay')?.downsideUsd)}</b><small>CoinGecko OHLCV-derived</small></div><div><span>HEDGE COST</span><b>{formatUsd(decision?.inputs?.hedgeCostUsd)}</b><small>quote notional · fee sensitivity</small></div><div><span>LIQUIDATION</span><b className="amber-text">GATED</b><small>Phoenix venue parity required</small></div></div></article><article className="hedge-card"><div className="card-heading"><div><h3>Hedge candidates</h3><p>Out-of-sample fit with funding sensitivity.</p></div><span className="risk-pill">NO AUTO-TRADE</span></div><div className="hedge-option selected"><div className="hedge-title"><span className="hedge-radio" /><div><b>{decision?.evidence?.hedge?.selectedAsset ? `${decision.evidence.hedge.selectedAsset.toUpperCase()} / SOL proxy` : 'Awaiting decision ticket'}</b><small>held-out historical sensitivity · not protection</small></div><strong>{formatUsd(decision?.inputs?.hedgeDownsideOffsetUsd)}</strong></div><div className="hedge-bar"><i /></div><p>Downside offset is derived from CoinGecko historical returns; basis, funding, margin and liquidation remain separately disclosed.</p></div><div className="hedge-option"><div className="hedge-title"><span className="hedge-radio empty" /><div><b>Reduce spot exposure</b><small>Jupiter quote-backed cost</small></div><strong>{formatUsd(decision?.inputs?.executionCostUsd)}</strong></div><div className="hedge-bar muted"><i /></div></div><div className="hedge-footer"><span className="status-dot amber" />Phoenix funding + liquidation are not production-cleared. Live perps remain disabled.</div></article></div></section>

        <section className="section-block activity-section" id="activity"><div className="section-heading"><div><span className="section-number">06</span><div><div className="eyebrow">ACCOUNTABILITY</div><h2>Everything leaves a trail.</h2></div></div><button className="text-button" onClick={() => setNotice('Activity is private to this browser workspace until the Worker/D1 URL is configured.')}>Workspace privacy ↗</button></div><div className="activity-layout"><div className="activity-list"><div className="activity-row"><span className="activity-icon green">✓</span><div><b>CoinGecko observation recorded</b><small>{timeLabel(market.observedAt)} · source digest retained</small></div><span className="activity-mode">{market.mode}</span></div>{latestRun && <div className="activity-row"><span className="activity-icon blue">↗</span><div><b>Paper experiment {latestRun.id}</b><small>{latestRun.policies.length} policies · modeled outcomes</small></div><span className="activity-mode">paper</span></div>}{decision && <div className="activity-row"><span className="activity-icon orange">✦</span><div><b>Decision ticket {decision.id}</b><small>{decision.objective} · {horizonDays} day horizon</small></div><span className="activity-mode">ledger</span></div>}<div className="activity-row"><span className="activity-icon gray">◌</span><div><b>Live settlement gate</b><small>funded user, eligibility, simulation and explicit signature required</small></div><span className="activity-mode paused">paused</span></div></div><div className="gate-summary"><div className="summary-title"><span>RELEASE GATES</span><b>4 / 7 staged</b></div>{[['CoinGecko data rights', 'ready', 'source + timestamp'], ['Paper ledger', 'ready', 'browser persistence'], ['Orca exact math', 'gated', 'owner account required'], ['Phoenix live risk', 'blocked', 'funding / liquidation'], ['Mainnet submit', 'off', 'no backend signer']].map(([label, state, detail]) => <div className="gate-line" key={label}><span className={`gate-state ${state}`}>{state}</span><div><b>{label}</b><small>{detail}</small></div></div>)}</div></div></section>

        <section className="address-panel"><div><span className="eyebrow">PUBLIC ADDRESS EXPLORER</span><h3>Inspect Solana state without signing in.</h3><p>Helius reads balances and slots. Public data never implies authority to trade.</p></div><div className="address-form"><label htmlFor="address">Solana address</label><div><input id="address" placeholder="Paste a public address" value={address} onChange={(event) => setAddress(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void readPortfolio(); }} /><button className="outline-button" onClick={() => void readPortfolio()}>Read account ↗</button></div>{portfolio && <small className={portfolio.status === 'ok' ? 'green-text' : 'amber-text'}>{portfolio.status === 'ok' ? `${portfolio.sol?.toFixed(4)} SOL · slot ${portfolio.slot} · ${portfolio.tokens?.length || 0} token accounts` : portfolio.message}</small>}</div></section>

        <footer><div className="footer-brand"><span className="brand-mark">K</span><span><b>KEEL</b><small>capital management, from decision to execution.</small></span></div><div><span>COINGECKO INTELLIGENCE</span><span>SOLANA STATE</span><span>ORCA / JUPITER / PHOENIX GATES</span></div><small>Paper and local-test states are explicit. No financial advice. No guaranteed outcome.</small></footer>
      </section>
    </main>
  );
}
