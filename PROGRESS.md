# KEEL build progress

Updated 2026-12-10.

## Complete in this build

- Read and mapped the authoritative builder specification, technical handover and feasibility evidence archive.
- Created isolated Next.js/Vercel frontend and Cloudflare Worker/D1 API with a shared engine package.
- Implemented CoinGecko market observation, Jupiter V2 quote-only, Helius public account reads and paper experiment APIs.
- Replaced fixture decision inputs with fresh CoinGecko pool discovery, reserves, activity, OHLCV and historical series; decision tickets now require explicit capital and quote notional and mark missing pool-fee data as gated.
- Integrated the feasibility forward-execution, Orca accounting, held-out hedge and margin/liquidation stress paths into reusable engine and API code.
- Implemented the unified Capital Decision Lab and responsive views for Overview, Markets, Positions, Execution, Risk and Activity.
- Restructured the frontend into native App Router routes with a product-only landing page, shared workspace provider/layout, direct URL support and persistent browser context.
- Corrected hedge sign/selection and objective accounting, percentage-based price impact, no-false-fill completion, unknown fee/reward states, mint-keyed CoinGecko discovery and server-side CoinGecko ablation.
- Added private D1 workspace sessions, workspace-scoped receipts, bounded/idempotent paper writes, activity authorization and per-route rate limits.
- Completed the persistent TEMPO forward lifecycle: exact raw-amount validation, independent policy inventories, later timestamped observations, modeled fills, deadline/residual/completion accounting, subsequent marks and deterministic receipt replay.
- Removed unrelated quote reuse from decision and migration paths; unknown network fees, route fees, position fees, cost basis, liquidity and risk remain explicit unknowns rather than zero.
- Bound Orca observations to pool and token mint identities and exposed explicit cost-basis, LP-vs-hold and migration gates when the evidence is insufficient.
- Added Privy JWT verification, session expiry/revocation, wallet ownership challenges, D1 idempotency keys and durable observation/policy event tables.
- Added integer ledger invariants and isolation checks.
- Provisioned the scoped Cloudflare D1 database, applied migrations `0001_keel_core.sql` and `0002_private_receipts.sql`, deployed `keel-capital-api`, bound provider secrets, and enabled its workers.dev subdomain.
- Deployed the production Vercel project with `NEXT_PUBLIC_API_URL` pointing at the Worker; production health and provider routes were smoke-tested.

## Verification completed for this release candidate

- `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:worker` pass after the App Router split; browser and production verification are tracked below for the final deployment.
- The finance and server-ablation suite covers integer/raw-unit correctness, conservation, no-false-fill completion, unknown fee/reward/network handling, objective-sensitive ranking, held-out hedge fitting, liquidation stress, forward lifecycle, amount mismatch rejection and receipt replay.
- The deployed Worker reports live CoinGecko assets, 12 discovered pools, 90 OHLCV rows and quote-only gates; the liquidity-events endpoint is surfaced as unavailable when the provider does not publish events for the selected pool.
- The local decision smoke returns `mode: live-intelligence`, a selected historical hedge, 12 liquidation scenarios and an explicit pool-fee data gate when fee percentages are absent.
- The refreshed indigo/violet/cyan UI stylesheet is present, with the landing page separated from the functional workspace. Final Vercel and Worker deployment identifiers are recorded after the final push.
- Final Vercel and Worker identifiers are recorded here only after the final tested source is pushed and deployed. The previous identifiers above are historical baseline evidence, not the final release.

## Not silently claimed

- Live mainnet settlement, autonomous orders, production Phoenix perps, nonzero local fee payout, exact arbitrary-wallet Orca lifecycle and Nigerian eligibility.
