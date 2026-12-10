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
- Added integer ledger invariants and isolation checks.
- Provisioned the scoped Cloudflare D1 database, applied migrations `0001_keel_core.sql` and `0002_private_receipts.sql`, deployed `keel-capital-api`, bound provider secrets, and enabled its workers.dev subdomain.
- Deployed the production Vercel project with `NEXT_PUBLIC_API_URL` pointing at the Worker; production health and provider routes were smoke-tested.

## Verification completed for this release candidate

- Final repository HEAD for this release is `5ffa518ddea82eb6e5c6e559593f7af300e05117`; the deployed runtime source commit is recorded with the Vercel deployment below (the final HEAD change is release metadata only).
- `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:worker` pass after the App Router split; browser and production verification are tracked below for the final deployment.
- The finance and server-ablation suite passes 12 tests, including percentage-unit execution costs, no-false-fill completion, unknown fee/reward handling, objective-sensitive ranking, held-out hedge fitting and liquidation stress.
- The deployed Worker reports live CoinGecko assets, 12 discovered pools, 90 OHLCV rows and quote-only gates; the liquidity-events endpoint is surfaced as unavailable when the provider does not publish events for the selected pool.
- The local decision smoke returns `mode: live-intelligence`, a selected historical hedge, 12 liquidation scenarios and an explicit pool-fee data gate when fee percentages are absent.
- The refreshed indigo/violet/cyan UI stylesheet is present, with the landing page separated from the functional workspace. Final Vercel and Worker deployment identifiers are recorded after the final push.
- Final runtime source is pushed to `main` at commit `fb778df71aa981802d4d33d6c5b29a96d3a5c78c`.
- Production Vercel deployment `dpl_Ax8pgqnRD2rcBu2cmJ5YUYhLP3ka` is `READY` at `https://keel-capital-decision-lab.vercel.app`; its deployment metadata is tied to runtime commit `bdfd24b05cd7c083a93407db0be27ccb89c6fa5e`.
- Production browser verification passed for `/`, all eight workspace routes, client navigation from Markets to Decision Lab, back navigation, direct loads, refresh-equivalent loads, and no horizontal overflow at desktop (1440px), tablet (1024px) and mobile (390px).
- Final Worker deployment version is `391fd45d2a3b4fcfbf0df3b90f639880`; Worker verification returned CoinGecko markets with 12 pools, Jupiter Swap V2 quote-only evidence, private receipt write `201`, scoped activity `200`, and unauthenticated activity `401`.
- Production API verification returned live CoinGecko market observations with 12 pools and 90 OHLCV rows, a six-alternative `live-intelligence` decision, and a three-policy TEMPO paper receipt with zero claimed fills.

## Not silently claimed

- Live mainnet settlement, autonomous orders, production Phoenix perps, nonzero local fee payout, exact arbitrary-wallet Orca lifecycle and Nigerian eligibility.
