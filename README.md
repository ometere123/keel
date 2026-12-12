# KEEL — Capital Decision Lab

KEEL is an isolated Next.js + Vercel frontend with a Cloudflare Workers + D1 API boundary for Solana capital decisions. The Capital Decision Lab determines where capital belongs, how much should move, when it should move, what risks remain and whether the decision ultimately justified itself.

Every alternative reads the same verified portfolio state, inventory, cost assumptions, observation provenance and integer ledger. CoinGecko is the defining market-intelligence layer; Helius/Solana and protocol state are accounting and execution truth.

The decision endpoint does not contain a portfolio fixture. It requires explicit paper capital, LP capital and quote notional, then derives the comparison from current CoinGecko prices, CoinGecko Onchain pool discovery/reserves/volume/transactions, selected-pool OHLCV and liquidity events, a Jupiter Swap V2 quote, and a held-out CoinGecko proxy-hedge analysis. Supplying a public wallet address additionally activates the Orca Whirlpools SDK position, range, raw liquidity, principal, fee and reward read path.

The deployed paper workflow records a persistent forward observation stream for three independent execution policies—immediate, scheduled and liquidity-aware. Start, later observation and subsequent outcome are separate lifecycle actions. A quote is not a fill: inventory, raw quantities, completion, residuals and cost status remain separate, and delayed policies cannot claim execution without a later eligible observation.

The frontend is a native App Router application. `/` is the product introduction; `/overview`, `/markets`, `/positions`, `/decision-lab`, `/execution`, `/risk`, `/activity` and `/settings` are deep-linkable workspace pages with shared wallet, session and portfolio context. No hash route is used.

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
- The Worker issues an opaque, hashed workspace session for private paper persistence. When `PRIVY_APP_ID` is configured, the session advertises the Privy-ready gate; live execution still requires independently validated identity, eligibility, funding, simulation, user signature and reconciliation.

Secrets never belong in the browser, repository, D1 rows or screenshots. Paper mode is enabled by default. `ENABLE_LIVE_*` and `ALLOW_MAINNET_SEND` remain false until the documented identity, eligibility, simulation, message-review and reconciliation gates are independently passed.

## Verify

```sh
npm run lint
npm run typecheck
npm test
npm run test:isolation
npm run build
npm run build:worker
npm run test:browser # with a local Next server running on :3000

# deployed Worker smoke (read-only; optional D1 write with WORKER_SMOKE_WRITE=true)
WORKER_URL=https://keel-capital-api.delealufejoel.workers.dev npm run smoke:worker
```

The test suite covers raw-unit valuation, LP principal/fee/reward separation, perpetual collateral/equity, conservation, unique component IDs, quote-backed paper runs, percentage-unit execution costs, movement hurdles, common-capital frontier dominance, size-specific execution curves, objective-sensitive alternatives, held-out hedge fitting, margin/liquidation stress and a genuine server-side CoinGecko dependency ablation. Worker builds are dry runs. No CI test broadcasts to mainnet.

## How the track integrations are used

- **CoinGecko is indispensable:** mint-keyed Solana pool discovery, Analyst filtering when entitled, reserves, 24-hour volume, transactions, fee fields, selected-pool OHLCV, trades, liquidity events, token-security metadata, derivatives funding/open interest, current market marks and historical token series feed the Markets, Positions, Decision Lab and Risk routes. `KEEL_ABLATION=coingecko` fails the server-side observation path so the dependency cannot be hidden behind a frontend toggle. CoinGecko attribution is shown in the product.
- **Solana is meaningful:** Helius RPC reads public balances and Orca Whirlpool position NFTs, pool/mint identities, ranges, raw underlying quantities, protocol fee/reward quotes and slot-tagged state. Jupiter Swap V2 supplies size-specific quote evidence. Surfpool/LiteSVM evidence remains local protocol-test evidence and is never represented as mainnet settlement.
- **Paper execution is complete:** every receipt persists observation timestamps, raw quote amounts, pool state, policy inventory, costs, completion, assumptions, rejection reasons and calculation version. D1 receipts are workspace-scoped, idempotent, integrity-checked and concurrency-controlled.
- **Receipts are replayable:** the authoritative Worker recomputes decision tickets, persists forward observations and policy events, records later outcomes, and exposes `GET /v1/receipts/:id/replay` for independent state equality and tamper checks. API details are in [docs/FRONTEND_HANDOVER.md](docs/FRONTEND_HANDOVER.md).

## Judge path

See [docs/DEMO.md](docs/DEMO.md) for the three-minute walkthrough, reproducible commands, screenshots and transparent limitations. The current source was extended on the existing project baseline; no unrelated repositories or credentials are included.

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
- Perpetual venue adapters are local-test-only until market parity, funding, liquidation, oracle freshness and same-ledger reconciliation are proven.
- No backend signer, custody, automatic real-money order, custom contract, gas sponsor or route bypass exists.
- Live transactions, if later enabled for eligible funded users, must be reviewed and signed per leg, independently simulated, reconciled against confirmed Solana state and idempotently recorded.

See [DECISIONS.md](DECISIONS.md), [FINDINGS.md](FINDINGS.md), [PROGRESS.md](PROGRESS.md), [evidence/README.md](evidence/README.md) and [docs/FEASIBILITY_INTEGRATION.md](docs/FEASIBILITY_INTEGRATION.md) for implementation boundaries and evidence mapping.
