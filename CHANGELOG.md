# Changelog

All notable changes to ChainCart are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] — 2026-07-07

The "actually an escrow product" release. Before this, the storefront could only
_fund_ escrow — the post-purchase lifecycle the contract was built for was
unreachable from the browser. This release ships that lifecycle end to end,
hardens the API, and deepens the test suite.

### Added

- **Full escrow lifecycle in the storefront.** New Orders (`/orders`) and
  Order-detail (`/orders/[id]`) pages with a live, role-aware escrow control
  panel: buyers can **confirm receipt** or **raise a dispute**, sellers can
  **refund** or **auto-release** (gated on a live countdown), and the arbiter can
  **resolve** a dispute either way — all wired to real signer transactions
  (`confirmReceived`, `raiseDispute`, `refund`, `autoRelease`, `resolveDispute`).
- **Live on-chain lifecycle visualizer.** An animated state rail
  (AWAITING → FUNDED → COMPLETE / REFUNDED / DISPUTED), an animated fee/payout
  split bar, the escrow's live ETH balance and accrued fees, and a 1-second
  auto-release countdown — polled from on-chain truth every few seconds.
- **Per-merchant sellers.** Each product now carries a `sellerAddress` (two
  distinct devnet merchants) threaded through order creation, replacing the
  single hardcoded `DEMO_SELLER`. Multi-party dispute/refund flows are now
  demoable against a real counterparty.
- **On-chain order book API.** `GET /escrow/orders` (list, walks the contract),
  `GET /escrow/orders/:id` enriched with fee/payout preview and
  `autoReleaseReached`, and `GET /orders?buyer=0x…` / `GET /escrow/orders?buyer=`
  filters. `/escrow/status` now also reports the contract's ETH balance and
  accrued fees.
- **Persisted order book.** Off-chain orders are snapshotted to a JSON store
  (`ORDERS_DB`, default `.data/orders.json`) so they — and their on-chain link —
  survive an API restart. Best-effort: falls back to memory if unwritable.
- **Demo seed mode.** `npm run seed` populates the deployed escrow with a spread
  of orders in every state (funded / complete / refunded / disputed) so the
  storefront comes up already full for a walkthrough.
- **One-command dev + Docker.** `npm run dev:all` (concurrently + wait-on) boots
  the devnet, deploys, seeds, then starts the API and storefront in order.
  `docker compose up --build` does the same in containers with healthchecks and
  a shared deployment-manifest volume.
- **Adversarial & property-based contract tests.** A `RevertingReceiver` proves
  `TransferFailed` is surfaced when a payout target rejects ETH; a
  `ReentrantSeller` proves `ReentrancyGuard` blocks a re-entrant payout with no
  double-spend; a property suite asserts value conservation
  (`payout + fee == amount`) across many amounts and fee settings.
- **API integration/e2e suite (supertest).** Boots the real Nest app and covers
  the `ValidationPipe` whitelist, the Stripe mock checkout + webhook, Shopify
  HMAC (401 on bad signature, verified on good), and graceful escrow-disconnect.
- **Coverage & gas gates in CI.** `solidity-coverage` + `REPORT_GAS` for the
  contracts, combined unit+e2e coverage for the API, an advisory **Slither**
  static-analysis job, and coverage artifacts uploaded per run.
- **Security hardening.** Global rate limiting (`@nestjs/throttler`), a tightened
  CORS allowlist (`CORS_ORIGINS`), a 1 MB body-size cap, an optional API-key
  guard on mutating routes (`API_KEY`, no-op by default), and graceful shutdown.

### Changed

- `EscrowService` now resolves the deployment authoritatively when
  `ESCROW_DEPLOYMENT` is set (no silent fallback to the auto-discovered manifest).
- Checkout funds the escrow against the order's resolved merchant and links to
  the new order page to manage the escrow after purchase.
- The README was overhauled (badges, honest coverage/gas notes, one-command
  quickstart, expanded architecture).

### Security

- No live Stripe keys are ever accepted (unchanged, re-tested).
- Webhook routes remain authenticated by their own HMAC and are intentionally
  exempt from the API-key guard.

## [1.0.0] — 2026

Initial release: Solidity escrow contract with a full Hardhat test suite, a
NestJS API (catalog, orders, on-chain escrow reads, Stripe test fallback,
Shopify webhooks), and a Next.js + React storefront with wallet-based escrow
funding and a fiat fallback. GitHub Actions CI across all three packages.

[1.1.0]: https://github.com/xj16/chaincart/releases/tag/v1.1.0
[1.0.0]: https://github.com/xj16/chaincart/releases/tag/v1.0.0
