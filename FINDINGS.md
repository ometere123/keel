# KEEL findings and limitations

This file records the implementation status without promoting the supplied feasibility archive into KEEL production proof.

## Implemented

- CoinGecko-led market observation route with attribution, timestamp, freshness and degraded state.
- Jupiter Swap V2 quote-only route with explicit `quote ≠ fill` semantics.
- Helius read-only public address exploration with Solana public-key validation and slot-tagged balances, plus an Orca Whirlpools SDK adapter that decodes owner position NFTs, current range/liquidity, raw principal, fee quotes, rewards and an independent amount cross-check.
- Unified Decision Lab with stay, withdraw, migrate, reduce, stay+hedge and migrate+hedge alternatives on one deterministic integer ledger.
- Persistent browser paper run history plus a workspace-scoped D1 receipt endpoint; each paper experiment records one shared timestamped observation stream with independent policy inventory, cost status, completion and rejection accounting.
- Orca/Phoenix state labels and release gates that refuse unsupported exact accounting or live claims.
- Responsive UI at mobile, tablet and desktop breakpoints; keyboard focus, reduced motion, labelled controls and contained horizontal tables.
- Native App Router landing/workspace routes, direct links, responsive navigation and browser back/forward coverage.
- CoinGecko mint-keyed token/pool discovery and a server-side dependency ablation test.

## Explicit limitations

- No funded mainnet transaction is broadcast by this project. Live execution remains disabled.
- The supplied investigation proved only local Orca/Jupiter and Phoenix fixtures, not mainnet settlement, same-slot multi-policy ranking or a coherent LP+perp wallet.
- Exact Orca position decoding requires a verified owner position/account path; without a wallet address the lab requires explicit LP capital and labels the case as paper input rather than inventing P&L.
- Phoenix funding, liquidation and venue parity are not proven; hedges are sensitivities, not protection recommendations.
- CoinGecko entitlement, quota and high-load behavior are environment/account dependent. REST is the bounded fallback.
- Paper history is mirrored to private D1 only when the configured Worker session is available; the local browser copy remains the offline fallback. Activity is not publicly readable and requires the workspace bearer token.
- Privy app configuration is surfaced as a deployment gate, while the zero-budget fallback is an opaque private paper session plus external wallet-standard connection. No unverified Privy token is accepted as identity.
