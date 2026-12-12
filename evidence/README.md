# KEEL evidence index

This directory separates reproducible evidence from claims KEEL deliberately does not make.

## Evidence levels

- **A — deterministic:** `packages/engine/test` covers integer valuation, conservation, objective scoring, hedge train/validation/test separation, liquidation stress, unknown propagation, forward lifecycle and receipt replay. These tests require no network and are suitable for CI.
- **B — live read-only:** the Worker smoke reads CoinGecko market observations and Jupiter Swap V2 quote evidence, then persists a paper receipt. It never sends a Solana transaction.
- **C — local protocol evidence:** the supplied feasibility archive contains Surfpool/LiteSVM and protocol adapter evidence. Those runs are methodology and local execution evidence only; they are not relabeled as mainnet settlement.
- **D — deliberately absent:** funded mainnet settlement, perpetual venue parity, automatic signing, regional eligibility and exact historical Orca deposit reconstruction are not claimed.

## Reproduce the forward receipt

```sh
npm install
npm test
WORKER_URL=https://keel-capital-api.delealufejoel.workers.dev npm run smoke:worker:lifecycle
```

The smoke records a new private paper receipt in the configured workspace database. It verifies two timestamped observations, independent policy fill sequences, subsequent outcome evaluation and server-side replay equality. The final run also verifies receipt integrity. It is safe to rerun because each run uses a new idempotency key and experiment id.

## Dependency ablation

`KEEL_ABLATION=coingecko` fails the Worker’s CoinGecko provider path. This is a server-side dependency failure, not a frontend switch: market observations, decision tickets and forward paper starts cannot silently fall back to fixtures. The deterministic test suite also exercises the provider-ablation contract.

## Attribution and limitations

CoinGecko, Jupiter, Solana/Helius, Orca Whirlpools and the supplied feasibility investigation are attributed in the README and product surfaces. No credentials, fabricated fills, or mainnet claims belong in this directory. Screenshots in `docs/screenshots/` are judge-facing product evidence; they do not substitute for a receipt or a test.
