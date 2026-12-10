import Link from 'next/link';

export default function LandingPage() {
  return (
    <main className="page">
      <section className="hero">
        <div className="hero-grid">
          <div className="hero-copy">
            <span className="tag foam">KEEL <b>CAPITAL DECISION LAB</b></span>
            <h1>Make the capital decision <em>before</em> you make the trade.</h1>
            <p>CoinGecko-led market intelligence, Solana position state and executable quote evidence in one accountable paper-trading workflow.</p>
            <div className="hero-actions">
              <Link className="pill coral lg" href={'/decision-lab' as never}>Open Decision Lab <span className="chip-arrow">↗</span></Link>
              <Link className="pill glass lg" href={'/markets' as never}>Explore live markets <span className="chip-arrow">→</span></Link>
            </div>
            <ul className="hero-points"><li>CoinGecko intelligence</li><li>Solana-connected</li><li>Paper-safe by default</li></ul>
          </div>
          <div className="sounding" aria-label="KEEL decision method">
            <div className="sounding-head"><span>CAPITAL CONTROL</span><time>01 / 04</time></div>
            <div className="sounding-main"><small>One shared observation stream</small><b>Observe → Decide</b><span className="delta">CoinGecko marks · Solana state</span></div>
            <dl className="sounding-rows"><div><dt>MOLT</dt><dd>Liquidity position</dd></div><div><dt>TEMPO</dt><dd>Paper execution</dd></div><div><dt>LEEWARD</dt><dd>Portfolio hedge</dd></div></dl>
          </div>
        </div>
      </section>

      <section className="block">
        <div className="head"><div><small>THE KEEL METHOD</small><h2>From market signal to accountable action.</h2></div><span className="fineprint">No quote is a fill. No missing input becomes zero.</span></div>
        <div className="duo">
          <article className="card"><div className="card-head"><div><h3>CoinGecko intelligence</h3><small>Mint-keyed market context</small></div><span className="tag line ok">01</span></div><p className="fineprint">Pool discovery, liquidity, activity, OHLCV and historical marks drive the decisions that follow.</p><Link className="link" href={'/markets' as never}>Open Markets →</Link></article>
          <article className="card"><div className="card-head"><div><h3>Unified capital control</h3><small>One ticket, six alternatives</small></div><span className="tag line ok">02</span></div><p className="fineprint">Compare liquidity release, migration, execution and hedging from the same capital and inventory state.</p><Link className="link" href={'/decision-lab' as never}>Open Decision Lab →</Link></article>
        </div>
      </section>

      <section className="block">
        <div className="head"><div><small>BUILT FOR EVIDENCE</small><h2>Receipts you can inspect and replay.</h2></div><Link className="link" href={'/activity' as never}>View activity →</Link></div>
        <div className="figures"><div><span>OBSERVE</span><b>CoinGecko</b><small>Market intelligence layer</small></div><div><span>ACCOUNT</span><b>Solana</b><small>Position and quote truth</small></div><div><span>EXECUTE</span><b>Paper-safe</b><small>Forward-recorded policies</small></div><div><span>RECONCILE</span><b>Receipts</b><small>Subsequent outcomes</small></div></div>
      </section>

      <section className="block card"><div className="card-head"><div><small>START WITHOUT RISK</small><h3>Bring a wallet or begin with paper capital.</h3></div><Link className="pill dark" href={'/settings' as never}>Configure workspace <span className="chip-arrow">→</span></Link></div><p className="fineprint">Mainnet settlement and backend signing remain disabled until independent security, eligibility, funding and reconciliation gates pass.</p></section>
    </main>
  );
}
