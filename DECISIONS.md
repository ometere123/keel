# KEEL decisions

## 2026-12-10 — staged provider boundaries

- CoinGecko REST is the primary market intelligence path. WebSocket is not required for the complete paper workflow; bounded polling, timestamps and stale-data gates are explicit.
- Helius is used for read-only Solana account and slot reads. Jupiter Swap V2 is used for bounded quote observations; `/order` quote-only semantics are not mixed with `/build` fill semantics.
- Orca Whirlpools is the initial exact LP adapter. The UI will not infer exact LP math for comparison-only venues.
- Phoenix Rise is exposed as a local-test risk gate only. The feasibility evidence did not prove venue funding, liquidation or mainnet market parity.
- Cloudflare Worker + D1 owns small API policy, observation metadata, idempotency and activity persistence. Heavy protocol SDK work remains in a client/Node runtime until bundle compatibility is proven.
- Vercel hosts the Next.js application. Railway is not needed because no infrastructure blocker is currently demonstrated.

## Live execution gate

Live execution is off by default. Before enabling any route, KEEL must verify signer/network/mint/position binding, exact message hash, program/account allowlists, writable/signer privileges, slippage and expiry, simulation, user-returned bytes, confirmed receipt, post-state ownership and idempotent reconciliation. No backend unilateral signing is permitted.
