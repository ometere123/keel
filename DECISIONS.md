# KEEL decisions

## 2026-12-10 — staged provider boundaries

- CoinGecko REST is the primary market intelligence path. WebSocket is not required for the complete paper workflow; bounded polling, timestamps and stale-data gates are explicit.
- Helius is used for read-only Solana account and slot reads. Jupiter Swap V2 is used for bounded quote observations; `/order` quote-only semantics are not mixed with `/build` fill semantics.
- Orca Whirlpools is the initial exact LP adapter. The UI will not infer exact LP math for comparison-only venues.
- Perpetual execution is exposed as a local-test risk gate only. The feasibility evidence did not prove venue funding, liquidation or mainnet market parity.
- Cloudflare Worker + D1 owns small API policy, observation metadata, idempotency and activity persistence. Heavy protocol SDK work remains in a client/Node runtime until bundle compatibility is proven.
- Vercel hosts the Next.js application. Railway is not needed because no infrastructure blocker is currently demonstrated.
- The App Router landing page is intentionally separate from the workspace so a judge can understand the product without loading a full dashboard; the workspace provider is scoped to the functional route group and persists wallet/session state in the browser.
- A quote observation cannot create a fill. Forward policies share the same timestamped observation stream and each carries its own raw inventory, cost status, completion and rejection reason. Scheduled execution requires a later recorded observation.
- Avoided downside is modeled risk reduction, never expected or realized return. Hedge candidates are selected on validation only; untouched test results are reported after selection.
- Missing Orca fee/reward data is unknown, not zero. Mint identity, raw quantities, slot and cost-basis availability are shown with the position.
- Every financial action has its own quote evidence or an explicit unknown cost. A one-SOL quote is never reused for an unrelated migration, reduction or hedge transition.
- The forward lifecycle uses an append-only stream. The same observations feed immediate, scheduled and liquidity-aware policies, but inventory, fills, costs, residuals and completion are independent; the receipt stores final marks so replay includes subsequent outcome evaluation.
- The Worker is the authority for persisted decision receipts: it validates CoinGecko freshness, distinct Jupiter quote digests, raw quantities and transition provenance before recomputing the integer ledger. Client calculations remain display inputs only.

## Live execution gate

Live execution is off by default. Before enabling any route, KEEL must verify signer/network/mint/position binding, exact message hash, program/account allowlists, writable/signer privileges, slippage and expiry, simulation, user-returned bytes, confirmed receipt, post-state ownership and idempotent reconciliation. No backend unilateral signing is permitted.
