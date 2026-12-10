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
  ['overview', 'Overview'], ['markets', 'Markets'], ['positions', 'Positions'], ['lab', 'Decision Lab'], ['execution', 'Execution'], ['risk', 'Risk'], ['activity', 'Activity'],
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

  const [activeSection, setActiveSection] = useState('overview');
  useEffect(() => {
    document.documentElement.classList.add('js');
    const revealer = new IntersectionObserver((entries) => entries.forEach((entry) => { if (entry.isIntersecting) { entry.target.classList.add('in'); revealer.unobserve(entry.target); } }), { threshold: 0.08, rootMargin: '0px 0px -6% 0px' });
    document.querySelectorAll('.reveal').forEach((node) => revealer.observe(node));
    const spy = new IntersectionObserver((entries) => entries.forEach((entry) => { if (entry.isIntersecting) setActiveSection(entry.target.id); }), { rootMargin: '-35% 0px -55% 0px' });
    navItems.forEach(([id]) => { const node = document.getElementById(id); if (node) spy.observe(node); });
    return () => { revealer.disconnect(); spy.disconnect(); };
  }, []);

  const equity = decision?.inputs?.startingEquityUsd;
  const lpCapital = decision?.inputs?.lpCapitalUsd;
  const residual = decision?.inputs ? decision.inputs.startingEquityUsd - decision.inputs.lpCapitalUsd : null;
  const lpShare = equity && lpCapital ? Math.min(1, Math.max(0, lpCapital / equity)) : 0;
  const RING = 2 * Math.PI * 52;
  const isLive = market.mode === 'live';
  const hedgeBeta = decision?.evidence?.hedge?.analyses?.[0]?.result.trainOnlyFit.beta;

  return (
    <main className="shell">
      <aside className="sidebar" aria-label="Primary navigation">
        <div className="brand">
          <span className="brand-mark" aria-hidden>K</span>
          <span><strong>KEEL</strong><small>Capital Decision Lab</small></span>
        </div>
        <div className="workspace-label"><span>Workspace</span><span className="workspace-pill"><i className="live-dot" />PAPER-01</span></div>
        <nav>
          {navItems.map(([id, label]) => (
            <button key={id} className={activeSection === id ? 'nav-item active' : 'nav-item'} aria-current={activeSection === id ? 'true' : undefined} onClick={() => scrollTo(id)}>
              <Icon name={id} size={17} />
              <span>{label}</span>
              {id === 'lab' && <em>Flagship</em>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="gate-card">
            <div className="gate-title"><span className="status-dot green" />Paper mode ready</div>
            <p>Live execution is separately gated. No backend signer, custody or unattended order.</p>
          </div>
          <button className="settings-button" onClick={() => setNotice('Paper runs are kept in this browser and mirrored to the configured Worker/D1 activity ledger when available.')}>
            <Icon name="settings" size={16} /><span>Workspace settings</span>
          </button>
        </div>
      </aside>

      <section className="content">
        <header className="topbar">
          <div className="mobile-brand"><span className="brand-mark" aria-hidden>K</span><strong>KEEL</strong></div>
          <div className="breadcrumbs"><span>Capital workspace</span><Icon name="slash" size={14} /><strong>Decision lab</strong></div>
          <div className="top-actions">
            <span className={`live-pill ${isLive ? '' : 'stale'}`}><i />{isLive ? 'Live' : 'Degraded'}</span>
            <button className={busy ? 'icon-button spinning' : 'icon-button'} aria-label="Refresh market data" onClick={() => void refreshData()}><Icon name="refresh" size={16} /></button>
            <button className="connect-button" onClick={() => void connectWallet()}><Icon name="wallet" size={16} />Connect wallet</button>
            <span className="avatar" aria-hidden>K</span>
          </div>
        </header>

        <div className="mobile-nav">
          {navItems.slice(0, 6).map(([id, label]) => <button key={id} className={activeSection === id ? 'on' : ''} onClick={() => scrollTo(id)}>{label}</button>)}
        </div>

        {notice && (
          <div className="notice" role="status">
            <Icon name="info" size={16} /><span>{notice}</span>
            <button onClick={() => setNotice('')} aria-label="Dismiss notification"><Icon name="x" size={14} /></button>
          </div>
        )}
        {marketLoading && <div className="loading-state" role="status"><span className="loading-spinner" />Retrieving CoinGecko market intelligence and an executable quote…</div>}
        {!marketLoading && marketError && (
          <div className="error-state" role="alert">
            <span className="error-icon"><Icon name="alert" size={16} /></span>
            <div><b>Fresh observations unavailable</b><small>{marketError} The decision lab is paused until the data gate clears.</small></div>
            <button onClick={() => void refreshData()}>Retry</button>
          </div>
        )}

        {/* ───────── HERO ───────── */}
        <section className="hero" id="overview">
          <div className="hero-copy">
            <div className="eyebrow in-up">Unified capital control</div>
            <h1 className="in-up" style={{ ['--d' as string]: '80ms' }}>Make the capital <mark>decision</mark> before you make the trade.</h1>
            <p className="in-up" style={{ ['--d' as string]: '160ms' }}>KEEL connects liquidity positions, execution cost and portfolio risk in one auditable ledger. The market signal is CoinGecko. The settlement truth is Solana.</p>
            <div className="hero-actions in-up" style={{ ['--d' as string]: '240ms' }}>
              <button className="primary-button" onClick={() => scrollTo('lab')}>Open decision lab <Icon name="arrow-up-right" size={16} /></button>
              <button className="quiet-button" onClick={() => scrollTo('markets')}>Explore markets</button>
            </div>
            <div className="hero-foot in-up" style={{ ['--d' as string]: '320ms' }}><span>Paper-first</span><span>Non-custodial</span><span>Every step logged</span></div>
          </div>

          <div className="receipt in-up" style={{ ['--d' as string]: '200ms' }} aria-label="Ledger snapshot">
            <span className="receipt-stamp">{isLive ? 'Observed' : 'Waiting'}</span>
            <div className="receipt-tag"><span>Ledger · PAPER-01</span><span>{timeLabel(market.observedAt)}</span></div>
            <div className="receipt-line"><span>SOL reference</span><b>{sol?.priceUsd ? formatUsd(sol.priceUsd) : '—'}</b></div>
            <div className="receipt-line"><span>Selected pool</span><b className="receipt-small">{market.selectedPool?.name || 'pending'}</b></div>
            <div className="receipt-line"><span>Pool reserve</span><b>{formatUsd(market.selectedPool?.reserveUsd, 0)}</b></div>
            <div className="receipt-line"><span>Jupiter quote</span><b>{quote?.outAmountRaw ? `${(Number(quote.outAmountRaw) / 1e6).toFixed(2)} USDC` : '—'}</b></div>
            <div className="receipt-bars" aria-hidden><i className="a" /><i className="b" /></div>
            <div className="receipt-total"><span>Intelligence → Settlement</span><b>CoinGecko · Solana</b></div>
          </div>
        </section>

        {/* ───────── TICKER ───────── */}
        <div className="ticker" aria-label="Asset ticker">
          <div className="ticker-track">
            {[0, 1].map((copy) => (
              <div className="ticker-set" key={copy} aria-hidden={copy === 1}>
                {assets.map((asset) => (
                  <span className="tick" key={`${copy}-${asset.id}`}>
                    <b>{asset.symbol}</b>
                    <i>{formatUsd(asset.priceUsd, asset.priceUsd && asset.priceUsd < 0.01 ? 6 : 2)}</i>
                    <em className={asset.change24h !== null && asset.change24h >= 0 ? 'positive' : 'negative'}>{asset.change24h === null ? '—' : `${asset.change24h >= 0 ? '+' : ''}${asset.change24h.toFixed(2)}%`}</em>
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>

        <section className="signal-strip reveal">
          <div>
            <span className="signal-kicker">Current signal</span>
            <strong>{isLive ? 'Liquidity is observable. Capital is not yet committed.' : 'Market intelligence is waiting for a fresh mark.'}</strong>
            <small>CoinGecko · {timeLabel(market.observedAt)} · {dataStatus}</small>
          </div>
          <div className="signal-actions">
            <button className={intelEnabled ? 'toggle on' : 'toggle'} onClick={() => setIntelEnabled(!intelEnabled)} aria-pressed={intelEnabled}><span className="toggle-track"><i /></span>CoinGecko intelligence</button>
            <span className={`data-quality ${isLive ? '' : 'stale'}`}><i />{dataStatus}</span>
          </div>
        </section>

        <section className="metrics-grid reveal" aria-label="Portfolio summary">
          <article className="metric-card accent">
            <div className="metric-top"><span>Reference NAV</span><span className="metric-icon"><Icon name="overview" size={15} /></span></div>
            <strong>{formatUsd(decision?.inputs?.startingEquityUsd)}</strong>
            <div className="metric-foot"><span className="green-text">User-supplied paper capital</span></div>
          </article>
          <article className="metric-card">
            <div className="metric-top"><span>Deployed LP</span><span className="metric-icon"><Icon name="positions" size={15} /></span></div>
            <strong>{formatUsd(decision?.inputs?.lpCapitalUsd)}</strong>
            <div className="metric-foot"><span>Position input</span><span className="neutral-text">Orca state if wallet supplied</span></div>
          </article>
          <article className="metric-card">
            <div className="metric-top"><span>Free cash</span><span className="metric-icon"><Icon name="cash" size={15} /></span></div>
            <strong>{formatUsd(residual)}</strong>
            <div className="metric-foot"><span>Derived balance</span><span className="green-text">from decision ticket</span></div>
          </article>
          <article className="metric-card">
            <div className="metric-top"><span>Quote cost</span><span className="metric-icon"><Icon name="execution" size={15} /></span></div>
            <strong>{formatUsd(decision?.inputs?.executionCostUsd)}</strong>
            <div className="metric-foot"><span className="amber-text">Jupiter observation</span><span>impact + route fees</span></div>
          </article>
        </section>

        {/* ───────── 01 MARKETS ───────── */}
        <section className="section-block reveal" id="markets">
          <div className="section-heading">
            <div><span className="section-number">01</span><div><div className="eyebrow">Market intelligence</div><h2>Find where capital has an edge.</h2></div></div>
            <div className="source-badge"><span className="source-mark">CG</span><span><b>CoinGecko</b><small>primary intelligence layer</small></span></div>
          </div>
          <div className="market-layout">
            <div className="market-table-card">
              <div className="card-heading">
                <div><h3>Solana watchlist</h3><p>Normalized market observations · pool discovery is research, not executable depth</p></div>
                <button className="text-button" onClick={() => void refreshData()}>Refresh <Icon name="refresh" size={14} /></button>
              </div>
              <div className="market-table" role="table">
                <div className="table-row table-head" role="row"><span>Asset</span><span>Reference price</span><span>24h</span><span>Liquidity context</span><span>Quality</span></div>
                {assets.slice(0, 4).map((asset, index) => (
                  <div className="table-row" role="row" key={asset.id}>
                    <span className="asset-cell"><i className={`coin coin-${index}`}>{asset.symbol.slice(0, 1)}</i><span><b>{asset.symbol}</b><small>{asset.name}</small></span></span>
                    <span className="price-cell" data-label="Price">{formatUsd(asset.priceUsd, asset.priceUsd && asset.priceUsd < 0.01 ? 6 : 2)}</span>
                    <span data-label="24h" className={asset.change24h !== null && asset.change24h >= 0 ? 'positive' : 'negative'}>{asset.change24h === null ? '—' : `${asset.change24h >= 0 ? '+' : ''}${asset.change24h.toFixed(2)}%`}</span>
                    <span className="bar-cell"><span className="mini-bars">{[22, 34, 28, 52, 44, 68, 61, 78].map((height, bar) => <i key={bar} style={{ height: `${Math.min(100, height + index * 4)}%` }} />)}</span><small>{index === 0 ? 'pool activity' : index === 1 ? 'stable quote' : 'long-tail context'}</small></span>
                    <span className={isLive ? 'quality live' : 'quality'}><i />{isLive ? 'observed' : 'paused'}</span>
                  </div>
                ))}
              </div>
              <div className="table-footer"><span>{market.attribution || 'CoinGecko market observations'}</span><span>Observed {timeLabel(market.observedAt)} · REST fallback is bounded</span></div>
            </div>

            <div className="insight-card">
              <div className="insight-head"><span className="insight-icon"><Icon name="sparkles" size={15} /></span><span className="eyebrow">KEEL finding</span><span className="confidence">{isLive ? 'Higher confidence' : 'Waiting'}</span></div>
              <h3>{isLive ? 'A quote is not a fill.' : 'Fresh data protects the decision.'}</h3>
              <p>{isLive ? 'CoinGecko frames the pool and liquidity context. Jupiter supplies a size-specific route. Only the user wallet and confirmed Solana state can establish execution.' : market.error || 'CoinGecko data is the gate for discovery, benchmarks and risk. Refresh before creating a paper run.'}</p>
              <div className="insight-list">
                <div><span>Discovery</span><b className="green-text">CoinGecko</b></div>
                <div><span>Routing</span><b>Jupiter V2</b></div>
                <div><span>Accounting</span><b>Solana / Orca</b></div>
              </div>
              <button className="outline-button" onClick={() => scrollTo('lab')}>Carry to decision lab <Icon name="arrow-right" size={15} /></button>
            </div>
          </div>
        </section>

        {/* ───────── 02 POSITIONS ───────── */}
        <section className="section-block reveal" id="positions">
          <div className="section-heading">
            <div><span className="section-number">02</span><div><div className="eyebrow">MOLT / Liquidity position</div><h2>Is this LP still earning its place?</h2></div></div>
            <span className="mode-chip">Orca Whirlpools · accounting gated</span>
          </div>
          <div className="position-grid">
            <article className="position-card featured">
              <div className="position-card-top">
                <div><span className="pool-token"><i className="pool-dot" />{market.selectedPool?.name || 'Observed pool pending'}</span><small>CoinGecko Onchain / GeckoTerminal · pool discovery</small></div>
                <span className="range-state"><i />Observed</span>
              </div>
              <div className="range-visual">
                <div className="range-axis"><span>reserve</span><div className="range-track"><i className="range-active" /><b className="range-marker" /></div><span>volume</span></div>
                <div className="range-current">Current SOL reference <b>{sol?.priceUsd ? formatUsd(sol.priceUsd) : 'awaiting mark'}</b></div>
              </div>
              <div className="position-stats">
                <div><span>Pool reserve</span><b>{formatUsd(market.selectedPool?.reserveUsd)}</b><small>CoinGecko observed</small></div>
                <div><span>LP capital</span><b>{formatUsd(decision?.inputs?.lpCapitalUsd)}</b><small>explicit or verified owner state</small></div>
                <div><span>Fee capacity</span><b className="green-text">{formatUsd(decision?.inputs ? decision.inputs.currentFeePerDayUsd * horizonDays : null)}</b><small>gross share estimate · separate</small></div>
              </div>
              <div className="position-warning"><Icon name="info" size={15} /><p>KEEL uses observed pool reserve, volume, fee percentage and OHLCV. Exact owner Orca principal, fees and rewards are decoded only when a public wallet address is supplied.</p></div>
            </article>

            <article className="allocation-card">
              <div className="card-heading"><div><h3>Capital allocation</h3><p>Explicit decision-ticket inputs only.</p></div><span className="mini-label">Observed / paper</span></div>
              <div className="allocation-ring">
                <svg viewBox="0 0 120 120" aria-hidden>
                  <circle className="ring-track" cx="60" cy="60" r="52" />
                  {equity ? <circle className="ring-resid" cx="60" cy="60" r="52" /> : null}
                  {equity ? <circle className="ring-lp" cx="60" cy="60" r="52" strokeDasharray={`${RING * lpShare} ${RING}`} /> : null}
                </svg>
                <div className="ring-center"><b>{formatUsd(decision?.inputs?.startingEquityUsd)}</b><small>reference capital</small></div>
              </div>
              <div className="legend">
                <div><i className="dot-orange" /><span>LP capital</span><b>{formatUsd(decision?.inputs?.lpCapitalUsd)}</b></div>
                <div><i className="dot-blue" /><span>Trade notional</span><b>{formatUsd(decision?.inputs?.tradeNotionalUsd)}</b></div>
                <div><i className="dot-green" /><span>Residual capital</span><b>{formatUsd(residual)}</b></div>
              </div>
              <button className="text-button" onClick={() => scrollTo('lab')}>Use in decision ticket <Icon name="arrow-right" size={14} /></button>
            </article>
          </div>
        </section>

        {/* ───────── 03 LAB ───────── */}
        <section className="lab-section reveal" id="lab">
          <div className="lab-heading">
            <div>
              <div className="eyebrow">03 / The flagship workflow</div>
              <h2>Capital Decision Lab</h2>
              <p>Same capital. Same scenarios. Six alternatives. One accountable decision.</p>
            </div>
            <span className="lab-stamp">Ledger<b>v1.0</b></span>
          </div>
          <div className="lab-grid">
            <div className="lab-controls">
              <div className="control-heading"><span className="step-number">1</span><div><h3>Frame the decision</h3><p>Every module reads this same ticket.</p></div></div>
              <label>Objective
                <select value={objective} onChange={(event) => setObjective(event.target.value)}>
                  <option value="risk-adjusted-capital">Risk-adjusted capital</option>
                  <option value="fee-income">Fee income</option>
                  <option value="liquidity-release">Liquidity release</option>
                  <option value="risk-reduction">Risk reduction</option>
                </select>
              </label>
              <label>Evaluation horizon
                <div className="segmented" role="group" aria-label="Evaluation horizon">{[3, 5, 10, 20].map((days) => <button key={days} type="button" className={horizonDays === days ? 'selected' : ''} aria-pressed={horizonDays === days} onClick={() => setHorizonDays(days)}>{days}d</button>)}</div>
              </label>
              <div className="decision-inputs">
                <label>Total capital<div className="input-wrap"><span>$</span><input type="number" min="0.01" placeholder="10,000" value={decisionCapital} onChange={(event) => setDecisionCapital(event.target.value)} /></div></label>
                <label>LP capital<div className="input-wrap"><span>$</span><input type="number" min="0.01" placeholder="5,000" value={decisionLpCapital} onChange={(event) => setDecisionLpCapital(event.target.value)} /></div></label>
                <label>Quote notional<div className="input-wrap"><span>$</span><input type="number" min="0.01" placeholder="250" value={decisionNotional} onChange={(event) => setDecisionNotional(event.target.value)} /></div></label>
              </div>
              <div className="ticket-source">
                <div><span className="source-mark small">CG</span><span>Observation source</span></div>
                <b>CoinGecko pools + OHLCV + Solana + Jupiter</b>
                <small>All decision inputs are explicit or observed; no fixture equity or costs are substituted.</small>
              </div>
              <button className="primary-button full" onClick={() => void createDecision()} disabled={busy || !intelEnabled}>Generate comparable alternatives <Icon name="arrow-right" size={16} /></button>
              {!intelEnabled && <p className="disabled-note">CoinGecko ablation is active. Re-enable intelligence to create a decision.</p>}
            </div>

            <div className="lab-results">
              <div className="results-top">
                <div><span className="eyebrow">Alternatives</span><h3>{decision ? 'One ledger, six paths.' : 'Your alternatives will appear here.'}</h3></div>
                {decision && <span className="decision-id">{decision.id}</span>}
              </div>
              {decision ? (
                <>
                  <div className="alternative-list">
                    {decision.result.alternatives.map((alternative) => (
                      <button key={alternative.id} className={selectedAlternative === alternative.id ? 'alternative selected' : 'alternative'} onClick={() => setSelectedAlternative(alternative.id)} aria-pressed={selectedAlternative === alternative.id}>
                        <span className="alternative-radio" />
                        <span className="alternative-main"><b>{alternative.label}</b><small>{alternative.feasibility.replace('-', ' ')} · {alternative.breakEvenDays ? `${alternative.breakEvenDays.toFixed(1)}d fee break-even` : 'no fee-only break-even'}</small></span>
                        <span className="alternative-value"><b className={alternative.netChangeUsd >= 0 ? 'positive' : 'negative'}>{alternative.netChangeUsd >= 0 ? '+' : ''}{formatUsd(alternative.netChangeUsd)}</b><small>observed/modelled net</small></span>
                      </button>
                    ))}
                  </div>
                  <div className="selected-detail">
                    <div><span className="eyebrow">Selected path</span><h4>{selected?.label}</h4></div>
                    <div className="detail-metrics">
                      <span><b>{formatUsd(selected?.endingEquityUsd)}</b><small>ending equity</small></span>
                      <span><b className="negative">-{formatUsd(selected?.downsideUsd)}</b><small>historical downside</small></span>
                      <span><b>{selected?.feasibility}</b><small>execution gate</small></span>
                    </div>
                  </div>
                </>
              ) : (
                <div className="empty-lab"><span className="empty-icon"><Icon name="sparkles" size={20} /></span><p>Enter explicit paper capital and a quote notional. KEEL will retrieve CoinGecko pool discovery, liquidity, OHLCV, historical hedge evidence, Solana position state and a Jupiter quote before ranking alternatives.</p></div>
              )}
            </div>
          </div>
        </section>

        {/* ───────── 04 EXECUTION ───────── */}
        <section className="section-block reveal" id="execution">
          <div className="section-heading">
            <div><span className="section-number">04</span><div><div className="eyebrow">TEMPO / Execution intelligence</div><h2>Measure the move before making it.</h2></div></div>
            <span className="mode-chip paper">Paper execution · persistent</span>
          </div>
          <div className="execution-grid">
            <article className="quote-card">
              <div className="card-heading">
                <div><h3>Forward experiment</h3><p>One intent · three policy budgets · no pool liquidity consumed.</p></div>
                <span className="quote-status"><i />{quote?.mode === 'quote-only' ? 'Quote ready' : 'Waiting'}</span>
              </div>
              <div className="intent-line">
                <span className="token-pair"><i className="coin coin-0">S</i>SOL<Icon name="arrow-right" size={14} /><i className="coin coin-1">U</i>USDC</span>
                <span className="quote-time">{timeLabel(quote?.observedAt)}</span>
              </div>
              <div className="quote-numbers">
                <div><span>Input observation</span><b>{quote?.inputAmountRaw ? `${(Number(quote.inputAmountRaw) / 1e9).toFixed(6)} SOL` : '—'}</b><small>Jupiter V2 request</small></div>
                <div><span>Output observation</span><b>{quote?.outAmountRaw ? `${(Number(quote.outAmountRaw) / 1e6).toFixed(2)} USDC` : '—'}</b><small>Jupiter V2 quote</small></div>
                <div><span>Price impact</span><b>{quote?.priceImpactPct ? `${quote.priceImpactPct}%` : '—'}</b><small>quote-level only</small></div>
              </div>
              <div className="paper-input">
                <label>Paper notional<div className="input-wrap"><span>$</span><input type="number" min="1" value={paperAmount} onChange={(event) => setPaperAmount(Number(event.target.value))} /></div></label>
                <button className="primary-button" onClick={() => void runPaperExperiment()} disabled={busy || !quote?.outAmountRaw || !intelEnabled}>Run paper experiment <Icon name="arrow-up-right" size={16} /></button>
              </div>
              <div className="paper-foot"><span><Icon name="lock" size={13} />No signing path</span><span><Icon name="check" size={13} />Quote ≠ fill</span><span><Icon name="activity" size={13} />Append-only replay</span></div>
            </article>

            <article className="policy-card">
              <div className="card-heading"><div><h3>Policy comparison</h3><p>Completion and cost stay separate.</p></div><span className="mini-label">Live-intel</span></div>
              {latestRun ? (
                <div className="policy-list">
                  {latestRun.policies.map((policy) => (
                    <div className="policy-row" key={policy.id}>
                      <div className="policy-name"><span className={`policy-icon ${policy.id}`} /><span><b>{policy.name}</b><small>{policy.status}</small></span></div>
                      <div className="policy-bar"><i style={{ width: `${policy.completedPct}%` }} /></div>
                      <span className="policy-cost">{formatUsd(policy.costUsd)}<small>cost</small></span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="policy-empty"><span className="empty-icon"><Icon name="execution" size={20} /></span><p>Run a paper experiment to populate immediate, scheduled and liquidity-aware outcomes from the same observed intent.</p></div>
              )}
              <div className="policy-note">Scheduled and liquidity-aware outcomes are modeled from contemporaneous observations. No causal ranking is claimed across different market slots.</div>
            </article>
          </div>
        </section>

        {/* ───────── 05 RISK ───────── */}
        <section className="section-block reveal" id="risk">
          <div className="section-heading">
            <div><span className="section-number">05</span><div><div className="eyebrow">LEEWARD / Portfolio risk</div><h2>Know what remains exposed.</h2></div></div>
            <span className="mode-chip warn">Phoenix · local test gate</span>
          </div>
          <div className="risk-grid">
            <article className="exposure-card">
              <div className="card-heading"><div><h3>Exposure map</h3><p>Held-out CoinGecko history, not a fixed basket.</p></div><span className="beta-chip">β {hedgeBeta?.toFixed(2) || '—'}</span></div>
              <div className="exposure-chart" aria-hidden>
                <svg viewBox="0 0 400 150" preserveAspectRatio="none">
                  <defs>
                    <linearGradient id="exA" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--amber)" stopOpacity=".28" /><stop offset="1" stopColor="var(--amber)" stopOpacity="0" /></linearGradient>
                  </defs>
                  {[30, 60, 90, 120].map((y) => <line key={y} x1="0" x2="400" y1={y} y2={y} className="grid-line" />)}
                  <path d="M0 96 C40 90 70 108 110 84 S180 52 220 70 S300 36 340 48 S385 30 400 24 L400 150 L0 150 Z" fill="url(#exA)" />
                  <path className="line-one" d="M0 96 C40 90 70 108 110 84 S180 52 220 70 S300 36 340 48 S385 30 400 24" />
                  <path className="line-two" d="M0 104 C50 100 80 112 120 98 S190 84 230 90 S310 70 350 72 S390 62 400 58" />
                </svg>
                <div className="chart-labels"><span>Now</span><span>+1d</span><span>+3d</span><span>+5d</span></div>
                <span className="chart-caption">Schematic · not a forecast</span>
              </div>
              <div className="risk-stats">
                <div><span>LP historical downside</span><b>{formatUsd(decision?.result.alternatives.find((item) => item.id === 'stay')?.downsideUsd)}</b><small>CoinGecko OHLCV-derived</small></div>
                <div><span>Hedge cost</span><b>{formatUsd(decision?.inputs?.hedgeCostUsd)}</b><small>quote notional · fee sensitivity</small></div>
                <div><span>Liquidation</span><b className="amber-text">Gated</b><small>Phoenix venue parity required</small></div>
              </div>
            </article>

            <article className="hedge-card">
              <div className="card-heading"><div><h3>Hedge candidates</h3><p>Out-of-sample fit with funding sensitivity.</p></div><span className="risk-pill">No auto-trade</span></div>
              <div className="hedge-option selected">
                <div className="hedge-title">
                  <span className="hedge-radio" />
                  <div><b>{decision?.evidence?.hedge?.selectedAsset ? `${decision.evidence.hedge.selectedAsset.toUpperCase()} / SOL proxy` : 'Awaiting decision ticket'}</b><small>held-out historical sensitivity · not protection</small></div>
                  <strong>{formatUsd(decision?.inputs?.hedgeDownsideOffsetUsd)}</strong>
                </div>
                <div className="hedge-bar"><i /></div>
                <p>Downside offset is derived from CoinGecko historical returns; basis, funding, margin and liquidation remain separately disclosed.</p>
              </div>
              <div className="hedge-option">
                <div className="hedge-title">
                  <span className="hedge-radio empty" />
                  <div><b>Reduce spot exposure</b><small>Jupiter quote-backed cost</small></div>
                  <strong>{formatUsd(decision?.inputs?.executionCostUsd)}</strong>
                </div>
                <div className="hedge-bar muted"><i /></div>
              </div>
              <div className="hedge-footer"><span className="status-dot amber" />Phoenix funding + liquidation are not production-cleared. Live perps remain disabled.</div>
            </article>
          </div>
        </section>

        {/* ───────── 06 ACTIVITY ───────── */}
        <section className="section-block activity-section reveal" id="activity">
          <div className="section-heading">
            <div><span className="section-number">06</span><div><div className="eyebrow">Accountability</div><h2>Everything leaves a trail.</h2></div></div>
            <button className="text-button" onClick={() => setNotice('Activity is private to this browser workspace until the Worker/D1 URL is configured.')}>Workspace privacy <Icon name="arrow-up-right" size={14} /></button>
          </div>
          <div className="activity-layout">
            <div className="activity-list">
              <div className="activity-row"><span className="activity-icon green"><Icon name="check" size={15} /></span><div><b>CoinGecko observation recorded</b><small>{timeLabel(market.observedAt)} · source digest retained</small></div><span className="activity-mode">{market.mode}</span></div>
              {latestRun && <div className="activity-row"><span className="activity-icon blue"><Icon name="arrow-up-right" size={15} /></span><div><b>Paper experiment {latestRun.id}</b><small>{latestRun.policies.length} policies · modeled outcomes</small></div><span className="activity-mode">paper</span></div>}
              {decision && <div className="activity-row"><span className="activity-icon orange"><Icon name="sparkles" size={15} /></span><div><b>Decision ticket {decision.id}</b><small>{decision.objective} · {horizonDays} day horizon</small></div><span className="activity-mode">ledger</span></div>}
              <div className="activity-row"><span className="activity-icon gray"><Icon name="lock" size={15} /></span><div><b>Live settlement gate</b><small>funded user, eligibility, simulation and explicit signature required</small></div><span className="activity-mode paused">paused</span></div>
            </div>
            <div className="gate-summary">
              <div className="summary-title"><span>Release gates</span><b>4 / 7 staged</b></div>
              {[['CoinGecko data rights', 'ready', 'source + timestamp'], ['Paper ledger', 'ready', 'browser persistence'], ['Orca exact math', 'gated', 'owner account required'], ['Phoenix live risk', 'blocked', 'funding / liquidation'], ['Mainnet submit', 'off', 'no backend signer']].map(([label, state, detail]) => (
                <div className="gate-line" key={label}><span className={`gate-state ${state}`}>{state}</span><div><b>{label}</b><small>{detail}</small></div></div>
              ))}
            </div>
          </div>
        </section>

        <section className="address-panel reveal">
          <div><span className="eyebrow">Public address explorer</span><h3>Inspect Solana state without signing in.</h3><p>Helius reads balances and slots. Public data never implies authority to trade.</p></div>
          <div className="address-form">
            <label htmlFor="address">Solana address</label>
            <div>
              <input id="address" placeholder="Paste a public address" value={address} onChange={(event) => setAddress(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void readPortfolio(); }} />
              <button className="outline-button" onClick={() => void readPortfolio()}>Read account <Icon name="arrow-up-right" size={15} /></button>
            </div>
            {portfolio && <small className={portfolio.status === 'ok' ? 'green-text' : 'amber-text'}>{portfolio.status === 'ok' ? `${portfolio.sol?.toFixed(4)} SOL · slot ${portfolio.slot} · ${portfolio.tokens?.length || 0} token accounts` : portfolio.message}</small>}
          </div>
        </section>

        <footer>
          <div className="footer-brand"><span className="brand-mark" aria-hidden>K</span><span><b>KEEL</b><small>Capital management, from decision to execution.</small></span></div>
          <div className="footer-links"><span>CoinGecko intelligence</span><span>Solana state</span><span>Orca / Jupiter / Phoenix gates</span></div>
          <small>Paper and local-test states are explicit. No financial advice. No guaranteed outcome.</small>
        </footer>
      </section>
    </main>
  );
}

/* ───────── icons ───────── */
const ICONS: Record<string, string> = {
  overview: 'M4 4h6v7H4zM14 4h6v4h-6zM14 12h6v8h-6zM4 15h6v5H4z',
  markets: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  positions: 'M12 3 3 8l9 5 9-5-9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5',
  lab: 'M9 3h6M10 3v6L4.6 18.2A1.6 1.6 0 0 0 6 20.6h12a1.6 1.6 0 0 0 1.4-2.4L14 9V3M7.5 15h9',
  execution: 'M13 2 4 14h7l-1 8 9-12h-7l1-8z',
  risk: 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3zM9 12l2 2 4-4',
  activity: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
  refresh: 'M20.5 12a8.5 8.5 0 1 1-2.6-6.1L20.5 8.5M20.5 3.5v5h-5',
  wallet: 'M3 7a2 2 0 0 1 2-2h13v4M3 7v10a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1v-3M21 10h-4a2 2 0 0 0 0 4h4z',
  'arrow-up-right': 'M7 17 17 7M8 7h9v9',
  'arrow-right': 'M5 12h14M13 6l6 6-6 6',
  x: 'M18 6 6 18M6 6l12 12',
  check: 'M20 6 9 17l-5-5',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16v-4M12 8h.01',
  alert: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  settings: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
  sparkles: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3zM19 16l.7 1.8L21.5 18.5l-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7L19 16z',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
  cash: 'M3 7h18v10H3zM12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM6.5 10v.01M17.5 14v.01',
  slash: 'M8 20 16 4',
};

function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={ICONS[name] || ICONS.info} /></svg>;
}
