# KEEL build progress

Updated 2026-12-10.

## Complete in this build

- Read and mapped the authoritative builder specification, technical handover and feasibility evidence archive.
- Created isolated Next.js/Vercel frontend and Cloudflare Worker/D1 API with a shared engine package.
- Implemented CoinGecko market observation, Jupiter V2 quote-only, Helius public account reads and paper experiment APIs.
- Replaced fixture decision inputs with fresh CoinGecko pool discovery, reserves, activity, OHLCV and historical series; decision tickets now require explicit capital and quote notional and mark missing pool-fee data as gated.
- Integrated the feasibility forward-execution, Orca accounting, held-out hedge and margin/liquidation stress paths into reusable engine and API code.
- Implemented the unified Capital Decision Lab and responsive views for Overview, Markets, Positions, Execution, Risk and Activity.
- Added integer ledger invariants and isolation checks.
- Provisioned the scoped Cloudflare D1 database, applied migration `0001_keel_core.sql`, deployed `keel-capital-api`, bound provider secrets, and enabled its workers.dev subdomain.
- Deployed the production Vercel project with `NEXT_PUBLIC_API_URL` pointing at the Worker; production health and provider routes were smoke-tested.

## Verification completed for this release candidate

- `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:isolation` and `npm run build:worker` pass.
- The engine suite passes 9 tests, including held-out hedge fitting and liquidation stress.
- The deployed Worker reports live CoinGecko assets, 12 discovered pools, 90 OHLCV rows and quote-only gates; the liquidity-events endpoint is surfaced as unavailable when the provider does not publish events for the selected pool.
- The local decision smoke returns `mode: live-intelligence`, a selected historical hedge, 12 liquidation scenarios and an explicit pool-fee data gate when fee percentages are absent.
- The refreshed indigo/violet/cyan UI stylesheet is present, the final Next build is green, and the production Vercel alias is serving the refreshed experience.
- Production decision smoke returns live-intelligence mode with an explicit pool-fee gate, selected historical hedge and 12 liquidation scenarios; production paper smoke returns all three forward policies.

## Not silently claimed

- Live mainnet settlement, autonomous orders, production Phoenix perps, nonzero local fee payout, exact arbitrary-wallet Orca lifecycle and Nigerian eligibility.
