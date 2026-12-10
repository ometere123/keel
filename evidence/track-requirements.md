# Track acceptance mapping

The official Long Tail Trading & Financial Markets with CoinGecko Data brief requires a meaningful CoinGecko product, Solana usage, correct numbers, a useful end-to-end workflow, reproducibility, public documentation, attribution and a short demo. KEEL maps those requirements as follows:

| Requirement | Reproducible KEEL evidence |
| --- | --- |
| CoinGecko is indispensable | `/v1/markets`, mint-keyed pool discovery, reserve/volume/activity, OHLCV, historical marks, server-side ablation and decision-ticket freshness gate |
| Solana is meaningful | Helius public reads, Orca Whirlpools pool/mint/position accounting and Jupiter Swap V2 size-specific quote evidence |
| Financial correctness | integer ledger, raw token amounts, conservation tests, unknown-not-zero states, independent quote actions and objective-sensitive alternatives |
| Execution is complete | TEMPO start/observe/outcome lifecycle, modeled fills, independent inventory, deadlines, residuals, costs, completion and replayable receipt |
| Risk is visible | LEEWARD train/validation/test hedge selection, funding/collateral/liquidation sensitivities and rejection gates |
| Reproducibility | `npm test`, `npm run typecheck`, `npm run build`, `npm run build:worker`, private receipt smoke and `docs/DEMO.md` |
| Safety | paper mode on, mainnet send/signing off, wallet ownership challenge, Privy verification, workspace isolation, idempotency and rate limits |

The Tally repository was used only as an engineering-discipline benchmark: explicit evidence levels, unknown propagation, provider resilience, security boundaries, tests, documentation and reconciliation. KEEL does not copy its source, product features or visual identity.
