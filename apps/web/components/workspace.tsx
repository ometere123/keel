'use client';

import { useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';

type Asset = { id: string; symbol: string; name: string; priceUsd: number | null; change24h: number | null };
type Market = { source: string; mode: string; observedAt: string; assets: Asset[]; error?: string; attribution?: string; selectedPool?: { address: string; name: string; reserveUsd: number | null; volumeUsd24h: number | null; feePercent: number | null } | null };
type Quote = { source: string; mode: string; observedAt: string; inputMint: string; outputMint: string; inputAmountRaw: string; outAmountRaw: string; otherAmountThresholdRaw: string; priceImpactPct: string | number | null; validity: string };
type Decision = { id: string; createdAt: string; result: { alternatives: Alternative[] }; objective: string; mode: string; inputs?: { startingEquityUsd: number; tradeNotionalUsd: number; lpCapitalUsd: number; currentFeePerDayUsd: number; candidateFeePerDayUsd: number; executionCostUsd: number; hedgeCostUsd?: number; hedgeDownsideOffsetUsd?: number; feeDataStatus?: string; quote?: Quote }; receiptId?: string; evidence?: { selectedPool?: { name: string; reserveUsd: number | null; volumeUsd24h: number | null; feePercent: number | null }; candidatePool?: { name: string; reserveUsd: number | null; volumeUsd24h: number | null; feePercent: number | null }; hedge?: { selectedAsset: string | null; analyses?: Array<{ id: string; result: { trainOnlyFit: { beta: number | null; correlation?: number | null }; unseenTest: { assetMaxDrawdown: number; hedgedMaxDrawdown: number; drawdownReduction?: number } } }> } } };
type Alternative = { id: string; label: string; costUsd?: number; benefitUsd?: number; riskReductionUsd?: number; objectiveScoreUsd?: number; feasibility: string; netChangeUsd: number; endingEquityUsd: number; downsideUsd: number; breakEvenDays: number | null };
type PaperRun = { id: string; createdAt: string; amountUsd: number; policies: Array<{ id: string; name: string; status: string; completedPct: number; costUsd: number | null; observationAt?: string }>; note: string; receiptId?: string; observed?: { coingecko?: { solPriceUsd?: number; pool?: { name?: string } | null }; jupiter?: Quote } };

const fallbackMarket: Market = {
  source: 'CoinGecko', mode: 'degraded', observedAt: new Date(0).toISOString(),
  assets: [
    { id: 'solana', symbol: 'SOL', name: 'Solana', priceUsd: null, change24h: null },
    { id: 'usd-coin', symbol: 'USDC', name: 'USD Coin', priceUsd: 1, change24h: 0 },
    { id: 'bonk', symbol: 'BONK', name: 'Bonk', priceUsd: null, change24h: null },
    { id: 'raydium', symbol: 'RAY', name: 'Raydium', priceUsd: null, change24h: null },
  ],
};

const routeOf: Record<string, string> = { overview: '/overview', markets: '/markets', positions: '/positions', lab: '/decision-lab', execution: '/execution', risk: '/risk', activity: '/activity', settings: '/settings' };

const navItems = [
  ['overview', 'Overview'], ['markets', 'Markets'], ['positions', 'Positions'], ['lab', 'Decision Lab'], ['execution', 'Execution'], ['risk', 'Risk'], ['activity', 'Activity'], ['settings', 'Settings'],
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

export function Workspace() {
  const router = useRouter();
  const pathname = usePathname() || '/overview';
  const view = (pathname.split('/')[1] || 'overview') === 'decision-lab' ? 'lab' : (pathname.split('/')[1] || 'overview');
  const show = (id: string) => view === id;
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
      // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only state must be read after hydration
      if (Array.isArray(saved)) setRuns(saved);
    } catch { /* local persistence is optional */ }
  }, []);

  const [sessionToken, setSessionToken] = useState('');
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only state must be read after hydration
    try { setSessionToken(window.localStorage.getItem('keel:workspace-token') || ''); } catch { /* optional */ }
  }, []);
  useEffect(() => {
    if (!backendUrl || sessionToken) return;
    void fetch(`${backendUrl}/v1/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'paper-workspace' }) })
      .then((response) => response.ok ? response.json() : null)
      .then((body) => { if (body?.token) { setSessionToken(body.token); window.localStorage.setItem('keel:workspace-token', body.token); } })
      .catch(() => { /* paper runs still persist locally */ });
  }, [sessionToken]);

  async function refreshData() {
    setBusy(true);
    setMarketLoading(true);
    setMarketError('');
    try {
      const [marketResponse, quoteResponse] = await Promise.all([fetch(endpoint('/api/market', '/v1/markets'), { cache: 'no-store' }), fetch(endpoint('/api/quote?amount=1000000000', '/v1/quotes?amount=1000000000'), { cache: 'no-store' })]);
      const nextMarket = await marketResponse.json() as Market;
      const nextQuote = await quoteResponse.json() as Quote;
      setMarket(nextMarket);
      setQuote(nextQuote);
      if (!marketResponse.ok || nextMarket.mode === 'degraded') { setMarketError(nextMarket.error || 'Fresh CoinGecko observations are unavailable.'); setNotice('Provider refresh failed; decisions requiring fresh observations are paused.'); }
      else setNotice('Fresh provider observations received.');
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
      const next = [run, ...runs].slice(0, 25);
      setRuns(next);
      window.localStorage.setItem('keel:paper-runs', JSON.stringify(next));
      let shared = false;
      if (backendUrl && sessionToken) { const sharedResponse = await fetch(`${backendUrl}/v1/experiments`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${sessionToken}` }, body: JSON.stringify({ id: run.id, receiptId: run.receiptId, payload: JSON.stringify(run) }) }); shared = sharedResponse.ok; }
      setNotice(shared ? 'Paper run persisted locally and to the shared D1 activity ledger.' : 'Paper run persisted locally. Quotes are modeled observations, not fills.');
    } catch { setNotice('Paper run failed before creating a ledger event.'); }
    finally { setBusy(false); }
  }


  const scrollTo = (id: string) => { router.push((routeOf[id] || '/overview') as never); window.scrollTo({ top: 0 }); };

  const activeSection = view;
  useEffect(() => {
    document.documentElement.classList.add('js');
    const revealer = new IntersectionObserver((entries) => entries.forEach((entry) => { if (entry.isIntersecting) { entry.target.classList.add('in'); revealer.unobserve(entry.target); } }), { threshold: 0.06, rootMargin: '0px 0px -5% 0px' });
    document.querySelectorAll('.reveal').forEach((node) => revealer.observe(node));
    return () => { revealer.disconnect(); };
  }, [view]);

  const isLive = market.mode === 'live';
  const equity = decision?.inputs?.startingEquityUsd;
  const lpCapital = decision?.inputs?.lpCapitalUsd;
  const notional = decision?.inputs?.tradeNotionalUsd;
  const residual = decision?.inputs ? decision.inputs.startingEquityUsd - decision.inputs.lpCapitalUsd : null;
  const lpPct = equity && lpCapital ? Math.min(100, Math.max(0, (lpCapital / equity) * 100)) : 0;
  const hedgeBeta = decision?.evidence?.hedge?.analyses?.[0]?.result.trainOnlyFit.beta;
  const maxNet = Math.max(1, ...(decision?.result.alternatives.map((alternative) => Math.abs(alternative.netChangeUsd)) || [1]));
  const steps = [
    { label: 'Observe', detail: 'CoinGecko marks', state: isLive ? 'done' : 'wait' },
    { label: 'Decide', detail: 'Shared ticket', state: decision ? 'done' : isLive ? 'now' : 'wait' },
    { label: 'Simulate', detail: 'Paper policies', state: latestRun ? 'done' : decision ? 'now' : 'wait' },
    { label: 'Settle', detail: 'Wallet-signed, gated', state: 'lock' },
  ];

  if (pathname === '/') return null;

  return (
    <div className="app">
      <header className="nav">
        <div className="nav-inner">
          <a className="logo" href="#overview" onClick={(event) => { event.preventDefault(); scrollTo('overview'); }} aria-label="KEEL home"><Mark /><span>Keel</span></a>
          <nav className="nav-links" aria-label="Primary navigation">
            {navItems.map(([id, label]) => <button key={id} className={activeSection === id ? 'on' : ''} aria-current={activeSection === id ? 'true' : undefined} onClick={() => scrollTo(id)}>{label}</button>)}
          </nav>
          <div className="nav-actions">
            <span className={isLive ? 'status-chip live' : 'status-chip'}><i />{isLive ? 'Live data' : 'Degraded'}</span>
            <button className={busy ? 'round spinning' : 'round'} aria-label="Refresh market data" onClick={() => void refreshData()}><Icon name="refresh" size={17} /></button>
            <button className="pill dark" onClick={() => void connectWallet()}>Connect wallet<span className="chip-arrow"><Icon name="arrow-up-right" size={14} /></span></button>
          </div>
        </div>
      </header>

      <nav className="dock" aria-label="Sections">
        {navItems.map(([id, label]) => <button key={id} className={activeSection === id ? 'on' : ''} onClick={() => scrollTo(id)} aria-label={label}><Icon name={id} size={19} /><span>{label.replace('Decision Lab', 'Lab')}</span></button>)}
      </nav>

      <div className="page">
        {notice && (
          <div className="toast" role="status">
            <Icon name="info" size={17} /><span>{notice}</span>
            <button onClick={() => setNotice('')} aria-label="Dismiss notification"><Icon name="x" size={14} /></button>
          </div>
        )}
        {marketLoading && <div className="banner" role="status"><span className="spinner" />Retrieving CoinGecko market intelligence and an executable quote…</div>}
        {!marketLoading && marketError && (
          <div className="banner bad" role="alert">
            <Icon name="alert" size={18} />
            <div><b>Fresh observations unavailable</b><small>{marketError} The decision lab is paused until the data gate clears.</small></div>
            <button className="pill ghost sm" onClick={() => void refreshData()}>Retry</button>
          </div>
        )}

        {show('overview') && (<>
        {/* ───────── HERO ───────── */}
        <section className="hero" id="overview">
          <Contours />
          <div className="hero-grid">
            <div className="hero-copy">
              <span className="tag foam"><i />Unified capital control</span>
              <h1>Make the capital <em>decision</em> before you make the trade.</h1>
              <p>KEEL connects liquidity positions, execution cost and portfolio risk in one auditable ledger. The market signal is CoinGecko. The settlement truth is Solana.</p>
              <div className="hero-actions">
                <button className="pill foam lg" onClick={() => scrollTo('lab')}>Open decision lab<span className="chip-arrow"><Icon name="arrow-up-right" size={15} /></span></button>
                <button className="pill glass lg" onClick={() => scrollTo('markets')}>Explore markets</button>
              </div>
              <ul className="hero-points"><li>Paper-first</li><li>Non-custodial</li><li>Every step logged</li></ul>
            </div>

            <aside className="sounding" aria-label="Market sounding">
              <svg className="compass" viewBox="0 0 200 200" aria-hidden>
                <circle cx="100" cy="100" r="92" className="c-ring" />
                <circle cx="100" cy="100" r="70" className="c-ring faint" />
                {Array.from({ length: 48 }, (_, tick) => { const a = (tick / 48) * Math.PI * 2; const long = tick % 6 === 0; const r1 = 92; const r2 = long ? 82 : 87; return <line key={tick} x1={(100 + Math.sin(a) * r1).toFixed(2)} y1={(100 - Math.cos(a) * r1).toFixed(2)} x2={(100 + Math.sin(a) * r2).toFixed(2)} y2={(100 - Math.cos(a) * r2).toFixed(2)} className={long ? 'c-tick long' : 'c-tick'} />; })}
                <path className="c-needle" d="M100 28 L106 100 L100 172 L94 100 Z" />
              </svg>
              <div className="sounding-head"><span>Depth sounding</span><time>{timeLabel(market.observedAt)}</time></div>
              <div className="sounding-main"><small>SOL reference</small><b>{sol?.priceUsd ? formatUsd(sol.priceUsd) : '—'}</b>{sol?.change24h !== null && sol?.change24h !== undefined && <span className={sol.change24h >= 0 ? 'delta up' : 'delta down'}>{sol.change24h >= 0 ? '▲' : '▼'} {Math.abs(sol.change24h).toFixed(2)}%</span>}</div>
              <dl className="sounding-rows">
                <div><dt>Selected pool</dt><dd>{market.selectedPool?.name || 'pending'}</dd></div>
                <div><dt>Pool reserve</dt><dd>{formatUsd(market.selectedPool?.reserveUsd, 0)}</dd></div>
                <div><dt>Jupiter quote</dt><dd>{quote?.outAmountRaw ? `${(Number(quote.outAmountRaw) / 1e6).toFixed(2)} USDC` : '—'}</dd></div>
              </dl>
            </aside>
          </div>
        </section>
        </>)}

        {show('overview') && (<>
        {/* ───────── BEARINGS ───────── */}
        <section className="bearings reveal">
          <div className="bearings-top">
            <div>
              <h2>{isLive ? 'Liquidity is observable. Capital is not yet committed.' : 'Market intelligence is waiting for a fresh mark.'}</h2>
            <p>CoinGecko, {timeLabel(market.observedAt)}, {dataStatus.toLowerCase()}</p>
            </div>
            <div className="bearings-controls">
              <button className={intelEnabled ? 'switch on' : 'switch'} onClick={() => setIntelEnabled(!intelEnabled)} aria-pressed={intelEnabled}><span className="knob" /><b>CoinGecko intelligence</b></button>
              <span className={isLive ? 'status-chip live' : 'status-chip'}><i />{dataStatus}</span>
            </div>
          </div>
          <ol className="route">
            {steps.map((step, index) => <li key={step.label} className={step.state}><span className="node">{step.state === 'done' ? <Icon name="check" size={13} /> : step.state === 'lock' ? <Icon name="lock" size={12} /> : index + 1}</span><b>{step.label}</b><small>{step.detail}</small></li>)}
          </ol>
        </section>

        <section className="figures reveal" aria-label="Portfolio summary">
          <div><span>Reference NAV</span><b>{formatUsd(equity)}</b><small>User-supplied paper capital</small></div>
          <div><span>Deployed LP</span><b>{formatUsd(lpCapital)}</b><small>Position input, Orca state if wallet supplied</small></div>
          <div><span>Free cash</span><b>{formatUsd(residual)}</b><small>Derived from decision ticket</small></div>
          <div><span>Quote cost</span><b>{formatUsd(decision?.inputs?.executionCostUsd)}</b><small>Jupiter observation, impact and route fees</small></div>
        </section>
        </>)}

        {show('markets') && (<>
        {/* ───────── MARKETS ───────── */}
        <section className="block reveal" id="markets">
          <SectionHead title="Find where capital has an edge." kicker="Market intelligence" aside={<span className="source"><i>CG</i><span><b>CoinGecko</b><small>primary intelligence layer</small></span></span>} />
          <div className="markets">
            <div className="asset-grid">
              {assets.slice(0, 4).map((asset, index) => (
                <article className="asset" key={asset.id}>
                  <div className="asset-top">
                    <span className="asset-id"><i className={`coin c${index}`}>{asset.symbol.slice(0, 1)}</i><span><b>{asset.symbol}</b><small>{asset.name}</small></span></span>
                    <span className={isLive ? 'q live' : 'q'}><i />{isLive ? 'observed' : 'paused'}</span>
                  </div>
                  <div className="asset-price">{formatUsd(asset.priceUsd, asset.priceUsd && asset.priceUsd < 0.01 ? 6 : 2)}</div>
                  <div className="asset-bottom">
                    <span className={asset.change24h === null ? 'delta' : asset.change24h >= 0 ? 'delta up' : 'delta down'}>{asset.change24h === null ? '—' : `${asset.change24h >= 0 ? '▲' : '▼'} ${Math.abs(asset.change24h).toFixed(2)}%`}<em>24h</em></span>
                    <span className="spark" aria-hidden>{[22, 34, 28, 52, 44, 68, 61, 78].map((height, bar) => <i key={bar} style={{ height: `${Math.min(100, height + index * 4)}%` }} />)}</span>
                  </div>
                  <small className="asset-note">{index === 0 ? 'pool activity' : index === 1 ? 'stable quote' : 'long-tail context'}</small>
                </article>
              ))}
              <p className="fineprint">Normalized market observations. Pool discovery is research, not executable depth. {market.attribution || 'CoinGecko market observations'}. Observed {timeLabel(market.observedAt)}. REST fallback is bounded.</p>
            </div>

            <article className="finding">
              <span className="tag foam"><Icon name="sparkles" size={13} />KEEL finding<b>{isLive ? 'Higher confidence' : 'Waiting'}</b></span>
              <h3>{isLive ? 'A quote is not a fill.' : 'Fresh data protects the decision.'}</h3>
              <p>{isLive ? 'CoinGecko frames the pool and liquidity context. Jupiter supplies a size-specific route. Only the user wallet and confirmed Solana state can establish execution.' : market.error || 'CoinGecko data is the gate for discovery, benchmarks and risk. Refresh before creating a paper run.'}</p>
              <dl><div><dt>Discovery</dt><dd>CoinGecko</dd></div><div><dt>Routing</dt><dd>Jupiter V2</dd></div><div><dt>Accounting</dt><dd>Solana / Orca</dd></div></dl>
              <div className="finding-actions">
                <button className="pill foam" onClick={() => scrollTo('lab')}>Carry to decision lab<span className="chip-arrow"><Icon name="arrow-right" size={14} /></span></button>
                <button className="link light" onClick={() => void refreshData()}>Refresh <Icon name="refresh" size={13} /></button>
              </div>
            </article>
          </div>
        </section>
        </>)}

        {show('positions') && (<>
        {/* ───────── POSITIONS ───────── */}
        <section className="block reveal" id="positions">
          <SectionHead title="Is this LP still earning its place?" kicker="Liquidity position" aside={<span className="tag line">Orca Whirlpools, accounting gated</span>} />
          <div className="duo">
            <article className="card pos">
              <div className="pos-head">
                <div><h3>{market.selectedPool?.name || 'Observed pool pending'}</h3><small>CoinGecko Onchain / GeckoTerminal, pool discovery</small></div>
                <span className="q live"><i />Observed</span>
              </div>
              <div className="depth">
                <div className="depth-labels"><span>Reserve</span><span>Volume</span></div>
                <div className="depth-bar"><i className="band" /><i className="pin" /></div>
                <p>Current SOL reference <b>{sol?.priceUsd ? formatUsd(sol.priceUsd) : 'awaiting mark'}</b></p>
              </div>
              <dl className="stat-row">
                <div><dt>Pool reserve</dt><dd>{formatUsd(market.selectedPool?.reserveUsd)}</dd><small>CoinGecko observed</small></div>
                <div><dt>LP capital</dt><dd>{formatUsd(lpCapital)}</dd><small>Explicit or verified owner state</small></div>
                <div><dt>Fee capacity</dt><dd className="up">{formatUsd(decision?.inputs ? decision.inputs.currentFeePerDayUsd * horizonDays : null)}</dd><small>Gross share estimate, shown separately</small></div>
              </dl>
              <p className="note"><Icon name="info" size={15} />KEEL uses observed pool reserve, volume, fee percentage and OHLCV. Exact owner Orca principal, fees and rewards are decoded only when a public wallet address is supplied.</p>
            </article>

            <article className="card alloc">
              <div className="card-head"><div><h3>Capital allocation</h3><small>Explicit decision-ticket inputs only.</small></div><span className="tag line">Observed / paper</span></div>
              <div className="alloc-total"><small>Reference capital</small><b>{formatUsd(equity)}</b></div>
              <div className="stack" aria-hidden><i className="s-lp" style={{ width: `${lpPct}%` }} /><i className="s-res" style={{ width: equity ? `${100 - lpPct}%` : '0%' }} /></div>
              <ul className="legend">
                <li><i className="k-lp" /><span>LP capital</span><b>{formatUsd(lpCapital)}</b></li>
                <li><i className="k-trade" /><span>Trade notional</span><b>{formatUsd(notional)}</b></li>
                <li><i className="k-res" /><span>Residual capital</span><b>{formatUsd(residual)}</b></li>
              </ul>
              <button className="link" onClick={() => scrollTo('lab')}>Use in decision ticket <Icon name="arrow-right" size={14} /></button>
            </article>
          </div>
        </section>
        </>)}

        {show('lab') && (<>
        {/* ───────── LAB ───────── */}
        <section className="lab reveal" id="lab">
          <Contours subtle />
          <div className="lab-inner">
            <div className="lab-head">
              <div><span className="tag foam"><i />The flagship workflow</span><h2>Capital Decision <em>Lab</em></h2><p>Same capital. Same scenarios. Six alternatives. One accountable decision.</p></div>
              <span className="version">Ledger <b>v1.0</b></span>
            </div>
            <div className="lab-grid">
              <form className="ticket" noValidate onSubmit={(event) => { event.preventDefault(); void createDecision(); }}>
                <div className="ticket-title"><span className="num">1</span><div><h3>Frame the decision</h3><small>Every module reads this same ticket.</small></div></div>
                <label className="field"><span>Objective</span>
                  <select value={objective} onChange={(event) => setObjective(event.target.value)}>
                    <option value="risk-adjusted-capital">Risk-adjusted capital</option>
                    <option value="fee-income">Fee income</option>
                    <option value="liquidity-release">Liquidity release</option>
                    <option value="risk-reduction">Risk reduction</option>
                  </select>
                </label>
                <div className="field"><span>Evaluation horizon</span>
                  <div className="seg" role="group" aria-label="Evaluation horizon">{[3, 5, 10, 20].map((days) => <button key={days} type="button" className={horizonDays === days ? 'on' : ''} aria-pressed={horizonDays === days} onClick={() => setHorizonDays(days)}>{days}d</button>)}</div>
                </div>
                <div className="ticket-title second"><span className="num">2</span><div><h3>Commit paper capital</h3><small>Explicit inputs only.</small></div></div>
                <label className="field"><span>Total capital</span><div className="money"><i>$</i><input type="number" min="0.01" placeholder="10,000" value={decisionCapital} onChange={(event) => setDecisionCapital(event.target.value)} /></div></label>
                <div className="two">
                  <label className="field"><span>LP capital</span><div className="money"><i>$</i><input type="number" min="0.01" placeholder="5,000" value={decisionLpCapital} onChange={(event) => setDecisionLpCapital(event.target.value)} /></div></label>
                  <label className="field"><span>Quote notional</span><div className="money"><i>$</i><input type="number" min="0.01" placeholder="250" value={decisionNotional} onChange={(event) => setDecisionNotional(event.target.value)} /></div></label>
                </div>
                <div className="provenance"><span className="source small"><i>CG</i></span><div><b>CoinGecko pools + OHLCV + Solana + Jupiter</b><small>All decision inputs are explicit or observed; no fixture equity or costs are substituted.</small></div></div>
                <button type="submit" className="pill coral lg block-btn" disabled={busy || !intelEnabled}>Generate comparable alternatives<span className="chip-arrow"><Icon name="arrow-right" size={15} /></span></button>
                {!intelEnabled && <p className="warn-note">CoinGecko ablation is active. Re-enable intelligence to create a decision.</p>}
              </form>

              <div className="outcomes">
                <div className="outcomes-head">
                  <div><small>Alternatives</small><h3>{decision ? 'One ledger, six paths.' : 'Your alternatives will appear here.'}</h3></div>
                  {decision && <code>{decision.id}</code>}
                </div>
                {decision ? (
                  <>
                    <div className="paths" role="radiogroup" aria-label="Alternatives">
                      {decision.result.alternatives.map((alternative) => (
                        <button key={alternative.id} role="radio" aria-checked={selectedAlternative === alternative.id} className={selectedAlternative === alternative.id ? 'path on' : 'path'} onClick={() => setSelectedAlternative(alternative.id)}>
                          <span className="path-top">
                            <span className="path-name"><b>{alternative.label}</b><small>{alternative.feasibility.replace('-', ' ')}. {alternative.breakEvenDays ? `${alternative.breakEvenDays.toFixed(1)}d fee break-even` : 'no fee-only break-even'}</small></span>
                            <span className="path-val"><b className={alternative.netChangeUsd >= 0 ? 'up' : 'down'}>{alternative.netChangeUsd >= 0 ? '+' : ''}{formatUsd(alternative.netChangeUsd)}</b><small>observed/modelled net</small></span>
                          </span>
                          <span className="path-bar"><i className={alternative.netChangeUsd >= 0 ? 'pos' : 'neg'} style={{ width: `${Math.max(3, (Math.abs(alternative.netChangeUsd) / maxNet) * 100)}%` }} /></span>
                        </button>
                      ))}
                    </div>
                    <div className="chosen">
                      <div><small>Selected path</small><h4>{selected?.label}</h4></div>
                      <dl>
                        <div><dt>Ending equity</dt><dd>{formatUsd(selected?.endingEquityUsd)}</dd></div>
                        <div><dt>Historical downside</dt><dd className="down">-{formatUsd(selected?.downsideUsd)}</dd></div>
                        <div><dt>Execution gate</dt><dd>{selected?.feasibility}</dd></div>
                      </dl>
                    </div>
                  </>
                ) : (
                  <div className="void"><span className="orb"><Icon name="sparkles" size={20} /></span><p>Enter explicit paper capital and a quote notional. KEEL will retrieve CoinGecko pool discovery, liquidity, OHLCV, historical hedge evidence, Solana position state and a Jupiter quote before ranking alternatives.</p></div>
                )}
              </div>
            </div>
          </div>
        </section>
        </>)}

        {show('execution') && (<>
        {/* ───────── EXECUTION ───────── */}
        <section className="block reveal" id="execution">
          <SectionHead title="Measure the move before making it." kicker="Execution intelligence" aside={<span className="tag line ok">Paper execution, persistent</span>} />
          <div className="duo wide-left">
            <article className="card exp">
              <div className="card-head"><div><h3>Forward experiment</h3><small>One intent, three policy budgets, no pool liquidity consumed.</small></div><span className={quote?.mode === 'quote-only' ? 'q live' : 'q'}><i />{quote?.mode === 'quote-only' ? 'Quote ready' : 'Waiting'}</span></div>
              <div className="lane">
                <div className="node-token"><i className="coin c0">S</i><b>SOL</b><small>{quote?.inputAmountRaw ? `${(Number(quote.inputAmountRaw) / 1e9).toFixed(6)}` : '—'}</small></div>
                <div className="wire"><i /><span>{timeLabel(quote?.observedAt)}</span></div>
                <div className="node-token"><i className="coin c1">U</i><b>USDC</b><small>{quote?.outAmountRaw ? `${(Number(quote.outAmountRaw) / 1e6).toFixed(2)}` : '—'}</small></div>
              </div>
              <dl className="stat-row three">
                <div><dt>Input observation</dt><dd>{quote?.inputAmountRaw ? `${(Number(quote.inputAmountRaw) / 1e9).toFixed(6)} SOL` : '—'}</dd><small>Jupiter V2 request</small></div>
                <div><dt>Output observation</dt><dd>{quote?.outAmountRaw ? `${(Number(quote.outAmountRaw) / 1e6).toFixed(2)} USDC` : '—'}</dd><small>Jupiter V2 quote</small></div>
                <div><dt>Price impact</dt><dd>{quote?.priceImpactPct != null && quote.priceImpactPct !== '' && Number.isFinite(Number(quote.priceImpactPct)) ? `${Number(quote.priceImpactPct).toFixed(4)}%` : '—'}</dd><small>quote-level only</small></div>
              </dl>
              <div className="run">
                <label className="field"><span>Paper notional</span><div className="money"><i>$</i><input type="number" min="1" value={paperAmount} onChange={(event) => setPaperAmount(Number(event.target.value))} /></div></label>
                <button className="pill dark lg" onClick={() => void runPaperExperiment()} disabled={busy || !quote?.outAmountRaw || !intelEnabled}>Run paper experiment<span className="chip-arrow"><Icon name="arrow-up-right" size={15} /></span></button>
              </div>
              <ul className="guards"><li><Icon name="lock" size={13} />No signing path</li><li><Icon name="check" size={13} />Quote ≠ fill</li><li><Icon name="activity" size={13} />Append-only replay</li></ul>
            </article>

            <article className="card policies">
              <div className="card-head"><div><h3>Policy comparison</h3><small>Completion and cost stay separate.</small></div><span className="tag line">Live-intel</span></div>
              {latestRun ? (
                <ul className="policy-list">
                  {latestRun.policies.map((policy) => (
                    <li key={policy.id}>
                      <div className="policy-top"><span className={`dot-k ${policy.id}`} /><span><b>{policy.name}</b><small>{policy.status}</small></span><span className="policy-cost">{policy.costUsd === null ? 'unknown' : formatUsd(policy.costUsd)}<small>cost</small></span></div>
                      <div className="meter"><i style={{ width: `${policy.completedPct}%` }} /></div>
                      <small className="pct">{Math.round(policy.completedPct)}% complete</small>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="void small"><span className="orb"><Icon name="execution" size={20} /></span><p>Run a paper experiment to populate immediate, scheduled and liquidity-aware outcomes from the same observed intent.</p></div>
              )}
              <p className="fineprint">Scheduled and liquidity-aware outcomes are modeled from contemporaneous observations. No causal ranking is claimed across different market slots.</p>
            </article>
          </div>
        </section>
        </>)}

        {show('risk') && (<>
        {/* ───────── RISK ───────── */}
        <section className="block reveal" id="risk">
          <SectionHead title="Know what remains exposed." kicker="Portfolio risk" aside={<span className="tag line warn">Perpetual venue, local test gate</span>} />
          <div className="duo wide-left">
            <article className="card exposure">
              <div className="card-head"><div><h3>Exposure map</h3><small>Held-out CoinGecko history, not a fixed basket.</small></div><span className="beta">β {hedgeBeta?.toFixed(2) || '—'}</span></div>
              <div className="plot" aria-hidden>
                <svg viewBox="0 0 400 160" preserveAspectRatio="none">
                  <defs><linearGradient id="plotFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#2a4fd0" stopOpacity=".24" /><stop offset="1" stopColor="#2a4fd0" stopOpacity="0" /></linearGradient></defs>
                  {[40, 80, 120].map((y) => <line key={y} x1="0" x2="400" y1={y} y2={y} className="gl" />)}
                  <path d="M0 100 C40 94 70 112 110 88 S180 56 220 74 S300 40 340 52 S385 34 400 28 L400 160 L0 160 Z" fill="url(#plotFill)" />
                  <path className="ln a" d="M0 100 C40 94 70 112 110 88 S180 56 220 74 S300 40 340 52 S385 34 400 28" />
                  <path className="ln b" d="M0 110 C50 106 80 118 120 104 S190 90 230 96 S310 76 350 78 S390 68 400 64" />
                </svg>
                <div className="plot-x"><span>Now</span><span>+1d</span><span>+3d</span><span>+5d</span></div>
                <em>Schematic, not a forecast</em>
              </div>
              <dl className="stat-row three">
                <div><dt>LP historical downside</dt><dd>{formatUsd(decision?.result.alternatives.find((item) => item.id === 'stay')?.downsideUsd)}</dd><small>CoinGecko OHLCV-derived</small></div>
                  <div><dt>Hedge cost</dt><dd>{formatUsd(decision?.inputs?.hedgeCostUsd)}</dd><small>Quote notional, fee sensitivity</small></div>
                <div><dt>Liquidation</dt><dd className="warn">Gated</dd><small>Phoenix venue parity required</small></div>
              </dl>
            </article>

            <article className="card hedges">
              <div className="card-head"><div><h3>Hedge candidates</h3><small>Out-of-sample fit with funding sensitivity.</small></div><span className="tag line bad">No auto-trade</span></div>
              <div className="hedge on">
                  <div className="hedge-top"><span className="radio on" /><span><b>{decision?.evidence?.hedge?.selectedAsset ? `${decision.evidence.hedge.selectedAsset.toUpperCase()} / SOL proxy` : 'Awaiting decision ticket'}</b><small>Held-out historical sensitivity, not protection</small></span><strong>{formatUsd(decision?.inputs?.hedgeDownsideOffsetUsd)}</strong></div>
                <div className="meter"><i style={{ width: '72%' }} /></div>
                <p>Downside offset is derived from CoinGecko historical returns; basis, funding, margin and liquidation remain separately disclosed.</p>
              </div>
              <div className="hedge">
                <div className="hedge-top"><span className="radio" /><span><b>Reduce spot exposure</b><small>Jupiter quote-backed cost</small></span><strong>{formatUsd(decision?.inputs?.executionCostUsd)}</strong></div>
                <div className="meter dim"><i style={{ width: '38%' }} /></div>
              </div>
              <p className="gate-line"><i />Phoenix funding + liquidation are not production-cleared. Live perps remain disabled.</p>
            </article>
          </div>
        </section>
        </>)}

        {show('activity') && (<>
        {/* ───────── ACTIVITY ───────── */}
        <section className="block reveal" id="activity">
          <SectionHead title="Everything leaves a trail." kicker="Accountability" aside={<button className="link" onClick={() => setNotice('Activity is private to this browser workspace until the Worker/D1 URL is configured.')}>Workspace privacy <Icon name="arrow-up-right" size={14} /></button>} />
          <div className="duo wide-left">
            <ol className="timeline card">
              <li><span className="pin ok"><Icon name="check" size={13} /></span><div><b>CoinGecko observation recorded</b><small>{timeLabel(market.observedAt)}. Source digest retained</small></div><span className="mode">{market.mode}</span></li>
              {latestRun && <li><span className="pin"><Icon name="arrow-up-right" size={13} /></span><div><b>Paper experiment {latestRun.id}</b><small>{latestRun.policies.length} policies. Modeled outcomes</small></div><span className="mode">paper</span></li>}
              {decision && <li><span className="pin coral"><Icon name="sparkles" size={13} /></span><div><b>Decision ticket {decision.id}</b><small>{decision.objective}. {horizonDays} day horizon</small></div><span className="mode">ledger</span></li>}
              <li><span className="pin mute"><Icon name="lock" size={13} /></span><div><b>Live settlement gate</b><small>funded user, eligibility, simulation and explicit signature required</small></div><span className="mode hold">paused</span></li>
            </ol>
            <div className="card gates">
              <div className="card-head"><div><h3>Release gates</h3></div><b className="staged">4 / 7 staged</b></div>
              <ul>
                {[['CoinGecko data rights', 'ready', 'source + timestamp'], ['Paper ledger', 'ready', 'browser persistence'], ['Orca exact math', 'gated', 'owner account required'], ['Phoenix live risk', 'blocked', 'funding / liquidation'], ['Mainnet submit', 'off', 'no backend signer']].map(([label, state, detail]) => (
                  <li key={label}><span className={`gate ${state}`}>{state}</span><div><b>{label}</b><small>{detail}</small></div></li>
                ))}
              </ul>
            </div>
          </div>
        </section>
        </>)}

        {(show('settings') || show('positions')) && (<>
        {show('settings') && <section className="block" id="settings"><SectionHead title="Identity and data boundaries." kicker="Settings" aside={<span className="tag line">Review-only wallet · no backend signing</span>} /></section>}
        {/* ───────── EXPLORER ───────── */}
        <section className="explorer reveal">
          <div><h3>Inspect Solana state without signing in.</h3><p>Helius reads balances and slots. Public data never implies authority to trade.</p></div>
          <div className="explorer-form">
            <label htmlFor="address">Public Solana address</label>
            <div className="command">
              <input id="address" placeholder="Paste a public address" value={address} onChange={(event) => setAddress(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void readPortfolio(); }} />
              <button className="pill dark" onClick={() => void readPortfolio()}>Read account<span className="chip-arrow"><Icon name="arrow-up-right" size={14} /></span></button>
            </div>
            {portfolio && <small className={portfolio.status === 'ok' ? 'result ok' : 'result warn'}>{portfolio.status === 'ok' ? `${portfolio.sol?.toFixed(4)} SOL, slot ${portfolio.slot}, ${portfolio.tokens?.length || 0} token accounts` : portfolio.message}</small>}
          </div>
        </section>
        </>)}

        <footer className="foot">
          <div className="logo"><Mark /><span>Keel</span></div>
          <p>Capital management, from decision to execution.</p>
          <ul><li>CoinGecko intelligence</li><li>Solana state</li><li>Orca / Jupiter / Phoenix gates</li></ul>
          <small>Paper and local-test states are explicit. No financial advice. No guaranteed outcome.</small>
        </footer>
      </div>
    </div>
  );
}

/* ───────── pieces ───────── */
function SectionHead({ title, kicker, aside }: { title: string; kicker: string; aside?: React.ReactNode }) {
  return (
    <div className="head">
      <div><small>{kicker}</small><h2>{title}</h2></div>
      {aside}
    </div>
  );
}

function Mark() {
  return (
    <svg className="mark" viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="10" className="mk-bg" />
      <path d="M16 6.5v13" className="mk-line" />
      <path d="M7.5 19.5c2.4 5.2 14.6 5.2 17 0" className="mk-hull" />
      <circle cx="16" cy="6.5" r="2" className="mk-dot" />
    </svg>
  );
}

/** Procedural contour lines: deterministic, so server and client markup match. */
function Contours({ subtle = false }: { subtle?: boolean }) {
  const paths = Array.from({ length: 11 }, (_, i) => {
    const r = 70 + i * 34;
    const pts = Array.from({ length: 73 }, (_, k) => {
      const a = (k / 72) * Math.PI * 2;
      const wob = 1 + 0.07 * Math.sin(a * 3 + i * 0.7) + 0.04 * Math.sin(a * 5 - i * 0.4);
      return [800 + Math.cos(a) * r * 1.5 * wob, 260 + Math.sin(a) * r * 0.78 * wob] as const;
    });
    return `M${pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`;
  });
  return (
    <svg className={subtle ? 'contours subtle' : 'contours'} viewBox="0 0 1200 520" preserveAspectRatio="xMidYMid slice" aria-hidden>
      {paths.map((d, i) => <path key={i} d={d} style={{ animationDelay: `${i * -2.2}s` }} />)}
    </svg>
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
  'arrow-up-right': 'M7 17 17 7M8 7h9v9',
  'arrow-right': 'M5 12h14M13 6l6 6-6 6',
  x: 'M18 6 6 18M6 6l12 12',
  check: 'M20 6 9 17l-5-5',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16v-4M12 8h.01',
  alert: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  sparkles: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3zM19 16l.7 1.8L21.5 18.5l-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7L19 16z',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
};

function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={ICONS[name] || ICONS.info} /></svg>;
}
