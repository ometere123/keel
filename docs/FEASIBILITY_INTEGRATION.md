# Feasibility integration map

KEEL ports the supplied feasibility package into the production decision path. The archive remains evidence and methodology; the application re-runs the relevant calculations against fresh observations rather than replaying archived results.

| Investigation source | KEEL integration | Runtime evidence |
| --- | --- | --- |
| `src/capital-model.mjs` | Integer USD ledger, conservation helpers, LP-versus-hold comparison, scenario evaluation | `packages/engine/src/index.ts`, `packages/engine/test/index.test.ts` |
| `scripts/record-forward-execution-experiment.mjs` and `scripts/run-forward-execution-fill-experiment.mjs` | One timestamped quote observation stream with independent immediate, scheduled and liquidity-aware inventory/cost/completion accounting; scheduled execution requires a later observation | `apps/web/app/api/experiment/route.ts`, Worker `/v1/experiments` |
| `scripts/probe-orca-positions.mjs` and `scripts/probe-orca-accounting.mjs` | Owner NFT discovery, Whirlpool/tick-array decoding, raw principal, fee/reward quotes and independent amount cross-check | `apps/web/lib/orca.ts`, `/api/portfolio` |
| `scripts/backtest-proxy-hedge.mjs` | Train-only beta/correlation, validation-only selection, untouched-test cumulative return/drawdown and funding sensitivity | `fitOutOfSampleProxyHedge`, `/api/decision` evidence |
| `scripts/evaluate-hedge-liquidation.mjs` | Held-out margin replay across 5x/10x/20x and -8%/0%/8%/20% annual funding sensitivities with 3% maintenance assumption | `hedgeLiquidationStress`, `/api/decision` evidence |

## Live decision inputs

`POST /api/decision` requires explicit `startingEquityUsd`, `lpCapitalUsd` and `tradeNotionalUsd`. It then fetches CoinGecko current prices, Solana pool discovery, reserves, volume, transactions, OHLCV, trade/liquidity activity and historical token series; it requests a size-specific Jupiter Swap V2 order; and it optionally reads exact Orca state for a supplied public owner address.

Pool fee capacity is calculated only when CoinGecko publishes a fee percentage. If either selected pool lacks that field, migration alternatives are marked `pool-fee-data-gated`; the missing value is never silently converted into an attractive fee forecast. A Jupiter order is always labelled a bounded quote, never a fill. Hedge avoided downside is a modeled risk-reduction field and never enters expected or realized return. Missing Orca fees/rewards remain unknown. `KEEL_ABLATION=coingecko npm test` exercises the server-side dependency-ablation guard.

## Reproduction

```sh
npm install
npm test
npm run typecheck
npm run test:isolation
npm run build
npm run build:worker
```

The test suite includes raw-unit and equity conservation, LP fee/reward separation, quote-backed paper policies, caller-supplied decision observations, held-out hedge fitting and liquidation-stress replay. The isolation test confirms that no signing or transaction-submission primitive is present. Mainnet send remains disabled while the documented eligibility, simulation, review and reconciliation gates are incomplete.
