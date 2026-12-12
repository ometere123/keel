# Frontend handover — authoritative financial APIs

This handover is for the existing Claude-owned frontend. The final engineering phase does not alter its components, layouts, typography, colours, navigation or responsive behavior.

Ownership note: the existing landing copy contains legacy capability labels. Keep the current visual system, but migrate those labels to KEEL capability language at the next frontend-owned integration pass; this backend release does not edit Claude-owned UI files.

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

## Forward paper lifecycle

All requests use the same stream and the exact requested raw input amount:

1. `POST /v1/experiments` with `action: "start"` records the first CoinGecko + Jupiter observation.
2. `POST /v1/experiments` with `action: "observe"` records a later provider observation and updates the independent immediate, scheduled and liquidity-aware policy states.
3. `POST /v1/experiments` with `action: "outcome"` records subsequent CoinGecko marks and evaluates ending equity, costs, residuals and unknowns.
4. `GET /v1/receipts/:receiptId/replay` replays every timestamped observation and final marks and returns `matchesPolicyState` plus `integrityMatches`. An integrity failure is a hard evidence warning, not a successful replay.

Every mutating request should send a unique `Idempotency-Key`. A quote is evidence, not a fill; missing network fees, route fees, prices, reserves or liquidity do not become zero.

## CoinGecko and Solana contracts

- `GET /v1/markets` is the live CoinGecko market surface: mint-keyed pool discovery, selected pool, reserve/volume/activity, OHLCV and attribution.
- `GET /v1/execution/capacity?inputMint=...&outputMint=...&amounts=...` returns a bounded curve of distinct raw-amount Jupiter observations. The response includes `costStatus`, output-per-input, quote timestamps and `validity: "quote-only"`; an unavailable point must remain non-executable.
- `GET /v1/audit/swaps?wallet=...&limit=...` returns read-only Helius finalized transaction observations, signer-owned transfer evidence and explorer links. `benchmark.status` is `not-run` unless timestamp-aligned CoinGecko observations are available; transaction metadata alone is not execution quality.
- `GET /v1/quotes?inputMint=...&outputMint=...&amount=...` is a bounded Jupiter Swap V2 quote for that exact raw amount and never submits a transaction.
- The Orca adapter returns real pool address and token mint identities, raw underlying amounts, fee/reward status, and explicit cost-basis/LP-vs-hold/migration gates when history or a size-specific migration quote is unavailable.

## Decision response additions

`POST /v1/decisions` returns the existing `result` plus `frontier`:

```json
{
  "version": "frontier-v1",
  "objective": "risk-adjusted-capital",
  "startingCapitalUsdE12": "…",
  "startingInventoryByMint": { "USD": "…" },
  "frontier": ["stay"],
  "selectedId": "stay",
  "alternatives": [{
    "id": "migrate",
    "status": "eligible | reject | insufficient-evidence",
    "hurdle": {
      "status": "eligible | reject | insufficient-evidence",
      "requiredBenefitUsdE12": "…",
      "netBenefitUsdE12": "…",
      "breakEvenDays": 4
    },
    "dominatedBy": []
  }]
}
```

The frontend should show `insufficient-evidence` distinctly from a zero cost, keep `unknownFields` visible, and label modeled outcomes separately from realized outcomes. A `reject` alternative is a valid financial conclusion.

## Lifecycle error states and acceptance tests

Render these server errors as recoverable states: `workspace_session_required` (create or restore a session), `rate_limited` (back off), `idempotency_key_payload_mismatch` (new key required), `concurrent_update_retry` (reload the latest receipt), `provider_unavailable` or `no bounded quote` (pause the paper run), `receipt_replay_failed` (show evidence warning), and `integrityMatches: false` (do not present the receipt as authoritative).

Minimum integrated acceptance tests:

1. Refreshing or opening a direct workspace route preserves the session and does not duplicate a paper action.
2. Start, observe and outcome use the same stream id, show distinct timestamps, and preserve independent policy inventory, residuals, completion and cost status.
3. Reusing an idempotency key with a different request body is rejected with `409`.
4. A missing route/network/price/risk value renders as unknown or insufficient evidence, never `$0`.
5. The decision response shows common opening capital/inventory, movement hurdle, frontier status and receipt metadata.
6. Replay shows both policy equality and receipt integrity status.

Lifecycle sequence:

```text
session → server observation → start receipt (version 0)
                         ↘ later observation → compare-and-swap update (version 1+)
                         ↘ later mark → outcome update → replay + integrity verification
```

The current UI may continue using the `/api/*` Vercel fallback while adopting these Worker contracts. The fallback is not a reason to downgrade the Worker receipt semantics.
