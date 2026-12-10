import Link from 'next/link';
import type { AnchorHTMLAttributes, ReactNode } from 'react';

type NavLinkProps = { href: string; children: ReactNode } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>;
function NavLink({ href, children, ...props }: NavLinkProps) {
  return <Link href={href as never} {...props}>{children}</Link>;
}

export default function LandingPage() {
  return <main className="landing-page">
    <header className="landing-nav">
      <NavLink className="brand" href="/"><span className="brand-mark">K</span><span><strong>KEEL</strong><small>CAPITAL DECISION LAB</small></span></NavLink>
      <nav><NavLink href="/markets">Markets</NavLink><NavLink href="/decision-lab">Decision Lab</NavLink><NavLink href="/activity">Receipts</NavLink><NavLink href="/settings">Settings</NavLink></nav>
      <NavLink className="connect-button" href="/decision-lab">Open workspace ↗</NavLink>
    </header>

    <section className="landing-hero">
      <div className="hero-copy"><div className="eyebrow"><span className="eyebrow-line" /> UNIFIED CAPITAL CONTROL</div><h1>Make the capital<br /><span>decision</span> before<br />you make the trade.</h1><p>KEEL turns CoinGecko market intelligence, Solana position state and executable quote evidence into one accountable paper-trading workflow.</p><div className="hero-actions"><NavLink className="primary-button" href="/decision-lab">Open Decision Lab <span>↗</span></NavLink><NavLink className="quiet-button" href="/markets">Explore live markets <span>⌁</span></NavLink></div><div className="hero-trust"><span><i />CoinGecko-led</span><span><i />Solana-connected</span><span><i />Paper-safe by default</span></div></div>
      <div className="hero-orbit" aria-label="Capital decision system"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="orbit-core"><span>KEEL</span><small>capital<br />in motion</small></div><span className="orbit-label label-cg">COINGECKO<br /><b>INTELLIGENCE</b></span><span className="orbit-label label-sol">SOLANA<br /><b>SETTLEMENT</b></span><span className="orbit-label label-ledger">SHARED<br /><b>RECEIPT</b></span></div>
    </section>

    <section className="landing-strip"><div><span className="signal-kicker">THE PROBLEM</span><strong>Liquidity, execution and hedging are usually evaluated in separate windows.</strong></div><div><span className="signal-kicker">THE KEEL METHOD</span><strong>One timestamped observation stream. One capital context. Explicit unknowns.</strong></div></section>

    <section className="landing-section"><div className="section-heading"><div><span className="section-number">01</span><div><div className="eyebrow">CAPABILITIES</div><h2>From market signal to accountable action.</h2></div></div></div><div className="capability-grid">
      <NavLink href="/markets" className="capability-card"><span className="capability-index">01</span><b>CoinGecko intelligence</b><p>Mint-keyed Solana discovery, pool liquidity, trades, OHLCV and historical context drive the workflow.</p><span className="card-link">Open Markets →</span></NavLink>
      <NavLink href="/positions" className="capability-card"><span className="capability-index">02</span><b>MOLT position management</b><p>Orca position identity, underlying quantities, fees, rewards and range state stay bound to the real pool.</p><span className="card-link">Inspect Positions →</span></NavLink>
      <NavLink href="/execution" className="capability-card"><span className="capability-index">03</span><b>TEMPO execution intelligence</b><p>Forward paper experiments preserve raw amounts, observation timestamps, independent policy inventory and completion state.</p><span className="card-link">Run Execution →</span></NavLink>
      <NavLink href="/risk" className="capability-card"><span className="capability-index">04</span><b>LEEWARD portfolio risk</b><p>Validation-selected hedges are reported on untouched test data with funding, collateral and liquidation sensitivities.</p><span className="card-link">Review Risk →</span></NavLink>
    </div></section>

    <section className="landing-section methodology"><div className="method-copy"><div className="eyebrow"><span className="eyebrow-line" /> METHOD</div><h2>Evidence first. Unknowns visible.</h2><p>KEEL never turns missing fee data into zero income, a quote into a fill or avoided downside into realized profit. Every material conclusion can be inspected as a receipt.</p><NavLink className="outline-button" href="/activity">See receipt history <span>→</span></NavLink></div><div className="method-steps"><div><span>01</span><b>Observe</b><small>CoinGecko and Solana state</small></div><div><span>02</span><b>Compare</b><small>Shared inventory and ledger</small></div><div><span>03</span><b>Paper execute</b><small>Independent policy accounting</small></div><div><span>04</span><b>Reconcile</b><small>Receipt and later performance</small></div></div></section>

    <section className="landing-cta"><div><div className="eyebrow">READY FOR A REAL DECISION?</div><h2>Bring a wallet or start with paper capital.</h2><p>Explore fresh market intelligence first, then open a bounded, reproducible decision ticket.</p></div><div className="hero-actions"><NavLink className="primary-button" href="/decision-lab">Start with paper <span>↗</span></NavLink><NavLink className="quiet-button" href="/settings">Configure workspace <span>→</span></NavLink></div></section>
    <footer><div className="footer-brand"><span className="brand-mark">K</span><span><b>KEEL</b><small>capital management, from decision to execution.</small></span></div><div><span>COINGECKO INTELLIGENCE</span><span>SOLANA STATE</span><span>ORCA / JUPITER / PHOENIX GATES</span></div><small>Paper and local-test states are explicit. No financial advice. No guaranteed outcome.</small></footer>
  </main>;
}
