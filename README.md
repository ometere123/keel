# KEEL — Capital Decision Lab

KEEL is an isolated Next.js + Vercel frontend with a Cloudflare Workers + D1 API boundary for Solana capital decisions. It merges:

- **MOLT** — Orca Whirlpools position accounting and liquidity migration analysis.
- **TEMPO** — Jupiter Swap V2 size-specific execution intelligence and complete paper experiments.
- **LEEWARD** — CoinGecko historical risk context, hedge sensitivity and explicit Phoenix risk gates.

The Capital Decision Lab is the primary workflow. Every alternative reads the same ticket, inventory, cost assumptions, observation provenance and integer ledger. CoinGecko is the market intelligence layer; Helius/Solana and protocol state are accounting and execution truth.

The decision endpoint does not contain a portfolio fixture. It requires explicit paper capital, LP capital and quote notional, then derives the comparison from current CoinGecko prices, CoinGecko Onchain pool discovery/reserves/volume/transactions, selected-pool OHLCV and liquidity events, a Jupiter Swap V2 quote, and a held-out CoinGecko proxy-hedge analysis. Supplying a public wallet address additionally activates the Orca Whirlpools SDK position, range, raw liquidity, principal, fee and reward read path.

The deployed paper experiment records three forward observations—immediate, scheduled and liquidity-aware—with separate Jupiter-derived costs and an explicit no-trade state when the observed pool reserve cannot support the paper notional.

## Run locally

```sh
npm install
cp .env.example .env.local
npm run dev
```

Optional server-only variables enable live read-only observations:

- `COINGECKO_API_KEY` or `COINGECKO_PRO_API_KEY` for market observations.
- `JUPITER_API_KEY` for Swap V2 quote-only observations.
- `HELIUS_API_KEY` or `MAINNET_RPC_URL` for public Solana account reads.
- `NEXT_PUBLIC_PRIVY_APP_ID` / `PRIVY_APP_ID` for the user-owned Privy wallet gate. External Wallet Standard exploration works without it.

Secrets never belong in the browser, repository, D1 rows or screenshots. Paper mode is enabled by default. `ENABLE_LIVE_*` and `ALLOW_MAINNET_SEND` remain false until the documented identity, eligibility, simulation, message-review and reconciliation gates are independently passed.

## Verify

```sh
npm run lint
npm run typecheck
npm test
npm run test:isolation
npm run build
npm run build:worker

# deployed Worker smoke (read-only; optional D1 write with WORKER_SMOKE_WRITE=true)
WORKER_URL=https://keel-capital-api.delealufejoel.workers.dev npm run smoke:worker
```

The test suite covers raw-unit valuation, LP principal/fee/reward separation, perpetual collateral/equity, conservation, unique component IDs, quote-backed paper runs, unified alternatives, held-out hedge fitting and margin/liquidation stress. Worker builds are dry runs. No CI test broadcasts to mainnet.

## Deploy

### Cloudflare Worker + D1

Create a free, project-scoped D1 database and replace only `database_id` in `apps/api/wrangler.jsonc`. Apply the migration with `npx wrangler d1 migrations apply keel-capital-db --remote`, set secrets with `npx wrangler secret put ...`, then deploy with `npx wrangler deploy`. Do not put provider keys in `wrangler.jsonc`.

### Vercel

Deploy the repository root as a Next.js project. Set `NEXT_PUBLIC_API_URL` to the Worker URL and `NEXT_PUBLIC_PRIVY_APP_ID` to the public Privy application ID. The Vercel app retains read-only server routes as a resilient development fallback; production shared persistence is provided by the Worker/D1 API when configured.

Current deployment endpoints:

- Frontend: `https://keel-capital-decision-lab.vercel.app`
- Worker: `https://keel-capital-api.delealufejoel.workers.dev`
- D1 database: `keel-capital-db` (account-scoped; ID is in `apps/api/wrangler.jsonc`)

## Safety and financial boundaries

- Paper, local protocol-test and live-intelligence states are separate from live execution.
- A quote is never a fill. Paper fills are modeled and append-only; residual and missing quantities stay visible.
- LP NFTs, LP underlying, fees, rewards, collateral and perp notional are separate ledger components.
- Orca is the only exact LP adapter enabled initially. Other pools are comparison-only until protocol lifecycle evidence exists.
- Phoenix Rise is local-test-only until market parity, funding, liquidation, oracle freshness and same-ledger reconciliation are proven.
- No backend signer, custody, automatic real-money order, custom contract, gas sponsor or route bypass exists.
- Live transactions, if later enabled for eligible funded users, must be reviewed and signed per leg, independently simulated, reconciled against confirmed Solana state and idempotently recorded.

See [DECISIONS.md](DECISIONS.md), [FINDINGS.md](FINDINGS.md), [PROGRESS.md](PROGRESS.md) and [docs/FEASIBILITY_INTEGRATION.md](docs/FEASIBILITY_INTEGRATION.md) for implementation boundaries and evidence mapping.
