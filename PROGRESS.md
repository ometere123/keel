# KEEL build progress

Updated 2026-12-12.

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
- Completed the persistent forward lifecycle: exact raw-amount validation, independent policy inventories, later timestamped observations, modeled fills, deadline/residual/completion accounting, subsequent marks and deterministic receipt replay.
- Removed unrelated quote reuse from decision and migration paths; unknown network fees, route fees, position fees, cost basis, liquidity and risk remain explicit unknowns rather than zero.
- Bound Orca observations to pool and token mint identities and exposed explicit cost-basis, LP-vs-hold and migration gates when the evidence is insufficient.
- Added Privy JWT verification, session expiry/revocation, wallet ownership challenges, D1 idempotency keys and durable observation/policy event tables.
- Added integer ledger invariants and isolation checks.
- Provisioned the scoped Cloudflare D1 database, applied migrations `0001_keel_core.sql`, `0002_private_receipts.sql`, `0003_authoritative_lifecycle.sql` and `0004_integrity_and_concurrency.sql`, deployed `keel-capital-api`, bound provider secrets, and enabled its workers.dev subdomain.
- Deployed the production Vercel project with `NEXT_PUBLIC_API_URL` pointing at the Worker; production health and provider routes were smoke-tested.

## Verification completed for this release candidate

- `npm run lint`, `npm run typecheck`, `npm test`, `npm run build:worker` and `npm run secret-scan` pass after the App Router split; browser and production verification are tracked below for the final deployment.
- The finance and server-ablation suite covers integer/raw-unit correctness, conservation, no-false-fill completion, unknown fee/reward/network handling, objective-sensitive ranking, held-out hedge fitting, liquidation stress, forward lifecycle, amount mismatch rejection and receipt replay.
- The deployed Worker reports live CoinGecko assets, 12 discovered pools, 90 OHLCV rows and quote-only gates; the liquidity-events endpoint is surfaced as unavailable when the provider does not publish events for the selected pool.
- The local decision smoke returns `mode: live-intelligence`, a selected historical hedge, 12 liquidation scenarios and an explicit pool-fee data gate when fee percentages are absent.
- The current Chart design is preserved for the workspace, and `/` is a dedicated product introduction rather than a redirect. Production browser smoke passed direct loads and navigation for `/`, all eight workspace routes, desktop (1440px), tablet (1024px) and mobile (390px), with no horizontal overflow; refreshed evidence is in `docs/screenshots/`.
- Source commit `f4672b11f63bbd37b75826553c0f78ead144dac9` is pushed to `main` and deployed to Vercel as `dpl_5L2hBA7d2CgsNBLs8NXpj9X8Gxzn` (`READY`). The production alias is `https://keel-capital-decision-lab.vercel.app`.
- Migration `0004_integrity_and_concurrency.sql` is applied to D1; it adds stream versioning, idempotency request digests and receipt integrity records. The current Worker deployment is `f5102056c67f405994fe0f7141a9943c` with script tag `7551beae5bee448aaff6bb80cb8e05c3` at `https://keel-capital-api.delealufejoel.workers.dev`; health confirms paper mode and all mainnet-send gates off.
- The latest verified Worker lifecycle smoke receipt `receipt_smoke-forward-1797038320892` proved CoinGecko-backed two-observation persistence, three independent policy outcomes, unknown execution costs, deterministic `replayMatches: true` and persisted `integrityMatches: true`.

## Not silently claimed

- Live mainnet settlement, autonomous orders, production perpetuals, nonzero local fee payout, exact arbitrary-wallet cost basis and regional eligibility.
