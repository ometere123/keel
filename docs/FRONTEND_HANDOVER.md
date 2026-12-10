# Frontend handover — authoritative financial APIs

This handover is for the existing Claude-owned frontend. The final engineering phase does not alter its components, layouts, typography, colours, navigation or responsive behavior.

## Session and wallet ownership

- `POST /v1/session` returns an opaque seven-day bearer token. Send `{}` for the zero-budget paper session, or `{ "privyAccessToken": "..." }` for a server-verified Privy session.
- `DELETE /v1/session` revokes the bearer token.
- `POST /v1/wallet/challenge` with `{ "walletAddress": "<base58>" }` returns a five-minute UTF-8 Ed25519 challenge. `POST /v1/wallet/verify` with `{ challengeId, signature }` binds the verified wallet to the private workspace.
- Never persist the bearer token in a receipt or send provider secrets to the browser.

## Authoritative decision receipts

`POST /v1/decisions` requires an idempotency key and a server-validated ticket containing:

- `inputs`: common starting equity, objective and horizon;
- `observations.market`: a fresh `{ source: "CoinGecko", observedAt }` observation;
- `observations.quoteActions`: distinct, size-specific Jupiter Swap V2 quote observations;
- `calculations.transitions`: all six alternatives, with raw transition amounts, cost/benefit status and quote provenance.

The Worker recomputes the integer-ledger result. A client-supplied result is not authoritative. `GET /v1/decisions/:id` reads only the owning workspace; `POST /v1/decisions/:id/outcome` records a later mark.

## TEMPO forward paper lifecycle

All requests use the same stream and the exact requested raw input amount:

1. `POST /v1/experiments` with `action: "start"` records the first CoinGecko + Jupiter observation.
2. `POST /v1/experiments` with `action: "observe"` records a later provider observation and updates the independent immediate, scheduled and liquidity-aware policy states.
3. `POST /v1/experiments` with `action: "outcome"` records subsequent CoinGecko marks and evaluates ending equity, costs, residuals and unknowns.
4. `GET /v1/receipts/:receiptId/replay` replays every timestamped observation and final marks and returns `matchesPolicyState`.

Every mutating request should send a unique `Idempotency-Key`. A quote is evidence, not a fill; missing network fees, route fees, prices, reserves or liquidity do not become zero.

## CoinGecko and Solana contracts

- `GET /v1/markets` is the live CoinGecko market surface: mint-keyed pool discovery, selected pool, reserve/volume/activity, OHLCV and attribution.
- `GET /v1/quotes?inputMint=...&outputMint=...&amount=...` is a bounded Jupiter Swap V2 quote for that exact raw amount and never submits a transaction.
- The Orca adapter returns real pool address and token mint identities, raw underlying amounts, fee/reward status, and explicit cost-basis/LP-vs-hold/migration gates when history or a size-specific migration quote is unavailable.

The current UI may continue using the `/api/*` Vercel fallback while adopting these Worker contracts. The fallback is not a reason to downgrade the Worker receipt semantics.
