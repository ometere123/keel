'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useWorkspace } from './workspace-context';

const items: Array<[string, string, string]> = [
  ['/overview', 'Overview', '◈'],
  ['/markets', 'Markets', '⌁'],
  ['/positions', 'Positions', '◌'],
  ['/decision-lab', 'Decision Lab', '✦'],
  ['/execution', 'Execution', '↗'],
  ['/risk', 'Risk', '◇'],
  ['/activity', 'Activity', '≡'],
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { market, busy, error, notice, setNotice, refreshData, connectWallet } = useWorkspace();
  const dataStatus = market.mode === 'live' ? 'LIVE OBSERVATION' : 'DEGRADED / DATA GATED';
  return <main className="shell">
    <aside className="sidebar" aria-label="Primary navigation">
      <Link className="brand" href="/"><span className="brand-mark">K</span><span><strong>KEEL</strong><small>CAPITAL DECISION LAB</small></span></Link>
      <div className="workspace-label">WORKSPACE <span className="live-dot" /> PAPER-01</div>
      <nav>{items.map(([href, label, icon]) => <Link key={href} href={href as never} className={pathname === href ? 'nav-item active' : 'nav-item'}><span>{icon}</span>{label}{href === '/decision-lab' && <em>flagship</em>}</Link>)}</nav>
      <div className="sidebar-bottom"><div className="gate-card"><div className="gate-title"><span className="status-dot green" />Paper mode ready</div><p>Mainnet send is off. No backend signer, custody or unattended order.</p></div><Link className="settings-button" href={'/settings' as never}>◒ <span>Workspace settings</span></Link></div>
    </aside>
    <section className="content">
      <header className="topbar"><div className="mobile-brand"><Link href="/" className="brand-mark">K</Link><strong>KEEL</strong></div><div className="breadcrumbs"><span>CAPITAL WORKSPACE</span><b>/</b><strong>{items.find(([href]) => href === pathname)?.[1] || 'WORKSPACE'}</strong></div><div className="top-actions"><button className="icon-button" aria-label="Refresh market data" onClick={() => void refreshData()}>{busy ? '◌' : '↻'}</button><button className="connect-button" onClick={() => void connectWallet()}><span className="wallet-glyph">◈</span> Connect wallet</button><span className="avatar">K</span></div></header>
      <div className="mobile-nav">{items.slice(0, 6).map(([href, label]) => <Link key={href} href={href as never} className={pathname === href ? 'selected' : ''}>{label}</Link>)}</div>
      {notice && <div className="notice" role="status"><span>●</span>{notice}<button onClick={() => setNotice('')} aria-label="Dismiss notification">×</button></div>}
      {error && <div className="error-state" role="alert"><span>!</span><div><b>Fresh observations unavailable</b><small>{error}</small></div><button onClick={() => void refreshData()}>Retry</button></div>}
      <div className="workspace-status"><span className={market.mode === 'live' ? 'status-dot green' : 'status-dot amber'} />{dataStatus}<small>CoinGecko · {market.observedAt === new Date(0).toISOString() ? 'waiting for observation' : new Date(market.observedAt).toLocaleTimeString()}</small></div>
      {children}
    </section>
  </main>;
}
