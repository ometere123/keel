# KEEL findings and limitations

This file records the implementation status without promoting the supplied feasibility archive into KEEL production proof.

## Implemented

- CoinGecko-led market observation route with attribution, timestamp, freshness and degraded state.
- Jupiter Swap V2 quote-only route with explicit `quote ≠ fill` semantics.
- Helius read-only public address exploration with Solana public-key validation and slot-tagged balances, plus an Orca Whirlpools SDK adapter that decodes owner position NFTs, current range/liquidity, raw principal, fee quotes, rewards and an independent amount cross-check.
- Unified Decision Lab with stay, withdraw, migrate, reduce, stay+hedge and migrate+hedge alternatives on one deterministic integer ledger.
- Persistent browser paper run history plus a workspace-scoped D1 receipt endpoint; each forward experiment records a shared timestamped observation stream with independent policy inventory, cost status, completion, residuals, deadlines, rejection accounting, later marks and replay equality.
- Decision receipts are server-validated and independently replayable; subsequent outcomes are append-only and owner-scoped.
- Provider results are cached with short TTLs and in-flight deduplication; CoinGecko ablation fails closed on the server.
- Protocol state labels and release gates that refuse unsupported exact accounting or live claims.
- Responsive UI at mobile, tablet and desktop breakpoints; keyboard focus, reduced motion, labelled controls and contained horizontal tables.
- Native App Router landing/workspace routes, direct links, responsive navigation and browser back/forward coverage.
- CoinGecko mint-keyed token/pool discovery and a server-side dependency ablation test.
- CoinGecko Analyst capability probes for pool filtering, token security/holder metadata, derivatives funding/open interest and entitled wallet history; each capability has an observed or unavailable state.
- A size-specific execution capacity curve and read-only finalized-swap audit path keep raw quote amounts, transaction transfers, benchmark coverage and uncertainty separate.
- Canonical receipt digests, D1 integrity records, request-body-bound idempotency keys and optimistic stream versioning prevent silent receipt mutation and concurrent lifecycle overwrites.

## Explicit limitations

- No funded mainnet transaction is broadcast by this project. Live execution remains disabled.
- The supplied investigation proved only local protocol fixtures, not mainnet settlement, same-slot multi-policy ranking or a coherent LP+perpetual wallet.
- Exact Orca position decoding requires a verified owner position/account path; without a wallet address the lab requires explicit LP capital and labels the case as paper input rather than inventing P&L.
- Perpetual venue funding, liquidation and venue parity are not proven; hedges are sensitivities, not protection recommendations.
- CoinGecko entitlement, quota and high-load behavior are environment/account dependent. REST is the bounded fallback.
- Paper history is mirrored to private D1 only when the configured Worker session is available; the local browser copy remains the offline fallback. Activity is not publicly readable and requires the workspace bearer token.
- Privy access tokens are verified server-side against cached Privy JWKS when configured. Sessions expire and can be revoked; wallet ownership uses a one-time Ed25519 challenge. The zero-budget fallback is an opaque private paper session plus external wallet-standard connection. No unverified Privy token is accepted as identity.
- The current Orca adapter binds every observed position to its pool and token mints, but does not claim cost basis without deposit history. LP-vs-hold and migration results remain explicitly blocked or quote-required when that evidence is missing.
