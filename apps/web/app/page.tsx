import Link from 'next/link';

export default function LandingPage() {
  return (
    <main className="page">
      <section className="hero">
        <div className="hero-grid">
          <div className="hero-copy">
            <p className="hero-kicker">KEEL capital intelligence</p>
            <h1>Put capital where the <em>evidence</em> is.</h1>
            <p>CoinGecko market intelligence, verified Solana state and quote evidence in one paper-safe decision workflow.</p>
            <div className="hero-actions">
              <Link className="pill coral lg" href={'/decision-lab' as never}>Open the decision lab <span className="chip-arrow">↗</span></Link>
              <Link className="pill glass lg" href={'/markets' as never}>Read live markets <span className="chip-arrow">→</span></Link>
            </div>
            <ul className="hero-points"><li>CoinGecko first</li><li>Solana state</li><li>Paper by default</li></ul>
          </div>
          <div className="sounding" aria-label="KEEL decision method">
            <div className="sounding-head"><span>Current decision</span><time>fresh mark</time></div>
            <div className="sounding-main"><small>One shared observation stream</small><b>Observe → Decide</b><span className="delta">Market evidence and wallet state</span></div>
            <dl className="sounding-rows"><div><dt>Market</dt><dd>CoinGecko pools</dd></div><div><dt>Account</dt><dd>Solana positions</dd></div><div><dt>Action</dt><dd>Paper execution</dd></div></dl>
          </div>
        </div>
      </section>

      <section className="block">
        <div className="head"><div><h2>From market signal to accountable action.</h2></div><span className="fineprint">No quote is a fill. Missing information stays visible.</span></div>
        <div className="duo">
          <article className="card"><div className="card-head"><div><h3>CoinGecko intelligence</h3><small>Mint-keyed market context</small></div></div><p className="fineprint">Pool discovery, liquidity, activity, OHLCV and historical marks drive the decisions that follow.</p><Link className="link" href={'/markets' as never}>Read the markets →</Link></article>
          <article className="card"><div className="card-head"><div><h3>One capital ledger</h3><small>Comparable alternatives from the same starting state</small></div></div><p className="fineprint">Compare liquidity release, migration, execution and hedging without changing the capital or inventory underneath.</p><Link className="link" href={'/decision-lab' as never}>Open the decision lab →</Link></article>
        </div>
      </section>

      <section className="block">
        <div className="head"><div><h2>Receipts you can inspect and replay.</h2></div><Link className="link" href={'/activity' as never}>Read the activity →</Link></div>
        <div className="figures"><div><span>Market</span><b>CoinGecko</b><small>Pool and historical intelligence</small></div><div><span>Account</span><b>Solana</b><small>Position and quote truth</small></div><div><span>Execution</span><b>Paper-safe</b><small>Forward-recorded policies</small></div><div><span>Receipt</span><b>Replayable</b><small>Subsequent outcomes</small></div></div>
      </section>

      <section className="block card"><div className="card-head"><div><h3>Bring a wallet or begin with paper capital.</h3></div><Link className="pill dark" href={'/settings' as never}>Configure workspace <span className="chip-arrow">→</span></Link></div><p className="fineprint">Mainnet settlement and backend signing remain disabled until independent security, eligibility, funding and reconciliation gates pass.</p></section>
    </main>
  );
}
