# ⛓ ChainCart

**Crypto checkout with a real on-chain escrow — on a free local blockchain.**

[![CI](https://github.com/xj16/chaincart/actions/workflows/ci.yml/badge.svg)](https://github.com/xj16/chaincart/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-6c5ce7.svg)](LICENSE)
[![Contract coverage](https://img.shields.io/badge/Escrow.sol%20coverage-100%25%20lines-2ecc71.svg)](#tests--coverage)
[![Contract tests](https://img.shields.io/badge/contract%20tests-39%20passing-2ecc71.svg)](#tests--coverage)
[![Solidity](https://img.shields.io/badge/Solidity-0.8.24-363636.svg)](packages/contracts/contracts/Escrow.sol)
[![Node](https://img.shields.io/badge/Node-20%2B-339933.svg)](https://nodejs.org)

ChainCart is a complete, end-to-end e-commerce demo where a shopper pays in ETH
and the money is held by a **Solidity escrow smart contract** until the order is
delivered — and then **released, refunded, disputed, or auto-released right from
the storefront**. There's a **Stripe test-mode fiat fallback** for shoppers
without a wallet. The whole thing runs on a **free local Hardhat devnet** (chain
id `31337`): no faucet, no real gas, no paid API keys, no cloud account.

It's a monorepo of three real, working pieces:

| Package | Stack | What it does |
| --- | --- | --- |
| `packages/contracts` | Solidity 0.8.24, Hardhat, OpenZeppelin, TypeScript | The `Escrow` contract + full test suite (unit, adversarial, property) + deploy/seed scripts |
| `apps/api` | NestJS, ethers v6, Stripe | REST API: catalog, persisted orders, on-chain escrow reads, Stripe test payments, Shopify webhooks, rate limiting |
| `apps/storefront` | Next.js 14, React 18, ethers | Storefront: catalog, cart, wallet escrow checkout **and the full escrow lifecycle UI**, fiat fallback |

---

## The escrow is the whole point

Instead of the buyer paying the seller directly, funds are locked in the
contract and only move when one of these happens — **and every one of them is a
button in the storefront:**

- the **buyer confirms delivery** → funds release to the seller minus a platform fee, or
- the **buyer or seller raises a dispute** → the **arbiter** resolves it either way, or
- the **seller refunds** the buyer in full, or
- the **auto-release deadline** passes → the seller may claim payment (protects the seller from silent buyers).

The storefront's **Order page** reads the on-chain order live, figures out
whether the connected wallet is the buyer, seller, or arbiter, and shows only
the actions that role is allowed to take — with an animated lifecycle rail, a
live fee/payout split, the contract's ETH balance, and a running auto-release
countdown.

```
AWAITING_PAYMENT ─create─▶ FUNDED ─confirm──────▶ COMPLETE
                              │ ├─refund────────▶ REFUNDED
                              │ ├─raiseDispute─▶ DISPUTED ─resolve─▶ COMPLETE / REFUNDED
                              └─autoRelease────▶ COMPLETE   (after deadline)
```

---

## Features

- **Real escrow smart contract** — buyer confirmation, seller refunds,
  auto-release timeout, arbiter dispute resolution, a hard-capped platform fee
  (`MAX_FEE_BPS = 10%`), and withdrawable accrued fees. Uses OpenZeppelin
  `ReentrancyGuard` + `Ownable`, custom errors, and checks-effects-interactions.
- **Full lifecycle in the browser** — role-aware confirm / dispute / refund /
  auto-release / resolve, wired to real signer transactions, with a live
  animated state machine and per-merchant sellers (not a single hardcoded one).
- **39 contract tests**: the original lifecycle + revert-path suite, plus an
  **adversarial** suite (a reverting ETH receiver proving `TransferFailed`, a
  re-entrant seller proving the reentrancy guard) and a **property** suite
  asserting value conservation (`payout + fee == amount`) across many inputs.
- **NestJS API** — validated DTOs, a **persisted** order book (survives
  restarts), on-chain escrow reads with fee/payout previews, buyer filtering, a
  Stripe **test-mode** checkout (graceful mock when no key), and a Shopify
  webhook receiver with real HMAC-SHA256 verification. Rate-limited, CORS-locked,
  optional API-key guard.
- **One-command run** — `npm run dev:all` or `docker compose up --build` boots
  the devnet, deploys, seeds demo orders, and starts the API + storefront in the
  right order.
- **100% free & offline** — with no environment variables set, everything runs
  locally. No wallet? Use the mock fiat path.
- **Postman collection**, **GitHub Actions CI** (build, test, gas, coverage,
  Slither), MIT licensed.

---

## Quick start

### Option A — one command (recommended)

```bash
npm install
npm run dev:all        # devnet + deploy + seed + API + storefront, in order
```

Then open **http://localhost:3000**. The devnet comes up already seeded with
orders in every state (funded / complete / refunded / disputed).

### Option B — Docker

```bash
docker compose up --build      # same stack, containerized, with healthchecks
```

### Option C — four terminals (explicit)

```bash
npm install
npm run compile && npm test           # 39 contract tests

npm run node                          # terminal A: Hardhat JSON-RPC :8545
npm run deploy:local                  # terminal B: deploy the escrow
npm run seed                          # terminal B: (optional) seed demo orders
npm run dev:api                       # terminal C: API on :4000
npm run dev:storefront                # terminal D: storefront on :3000
```

### Trying the crypto lifecycle with MetaMask

1. Add a network in MetaMask: RPC `http://127.0.0.1:8545`, chain id `31337`.
2. Import a Hardhat test account printed by `npm run node` (pre-funded with test
   ETH — publicly known keys, devnet only). The seed script prints which
   accounts are the buyer, seller, and arbiter for each demo order.
3. **Pay with escrow** in the cart → your ETH locks in the contract.
4. Open the **order page** and, as the buyer, **confirm receipt** to release, or
   **raise a dispute**. Switch to the seller account to **refund** or
   **auto-release**; switch to the arbiter to **resolve** a dispute.

### Trying the fiat path

Click **Pay with card**. With no Stripe key this uses a free mock that marks the
order paid instantly. To use real Stripe **test mode**, set
`STRIPE_SECRET_KEY=sk_test_...` in `apps/api/.env` (test card
`4242 4242 4242 4242`). Live keys are rejected on purpose.

---

## Architecture

```
  Browser (Next.js + React)
    │  1. create order (off-chain record, persisted)   ┌───────────────────────┐
    ├──────────────────────────────────────────────────▶│   NestJS API (4000)   │
    │                                                    │  orders (persisted)   │
    │  2. connect wallet, createOrder{value}             │  escrow reads (ethers)│
    │     ─── funds ETH into escrow ───┐                 │  stripe test / mock   │
    │  3. confirm / dispute / refund /  │                │  shopify webhooks     │
    │     autoRelease / resolve ────────┤                │  rate limit + CORS    │
    ▼                                   ▼                └───────────┬───────────┘
  ┌───────────────┐   JSON-RPC 8545  ┌───────────────┐              │ reads / lists
  │  MetaMask /   │─────────────────▶│ Hardhat devnet │◀─────────────┘
  │  injected EIP │                  │  Escrow.sol    │
  └───────────────┘                  │  (31337)       │
                                     └───────────────┘
```

The **source of truth for money is the on-chain escrow**. The API's order book
is an off-chain record that links to a `chainOrderId`; the storefront reads
lifecycle state back from the chain live and reconciles against it.

---

## API reference

Base URL: `http://localhost:4000/api`. Import
[`postman/ChainCart.postman_collection.json`](postman/ChainCart.postman_collection.json).

| Method | Path | Description |
| --- | --- | --- |
| GET | `/health` | Liveness check |
| GET | `/products` / `/products/:id` | Catalog (each product carries a `sellerAddress`) |
| POST | `/orders` | Create an off-chain order from cart items |
| GET | `/orders` / `/orders?buyer=0x…` | List / filter orders |
| GET | `/orders/:id` | Fetch one order |
| POST | `/orders/:id/link-chain` | Link an order to its on-chain escrow id + tx |
| POST | `/orders/:id/cancel` | Cancel an order |
| GET | `/escrow/status` | Devnet + contract connectivity, balance, accrued fees |
| GET | `/escrow/contract` | Address + ABI for wallet transactions |
| GET | `/escrow/orders` / `?buyer=0x…` | **List** on-chain orders |
| GET | `/escrow/orders/:id` | On-chain order + fee/payout preview + auto-release state |
| GET/POST | `/payments/*` | Stripe test/mock checkout + webhook |
| GET/POST | `/shopify/*` | HMAC-verified Shopify order webhook |

Mutating `/orders` routes accept an optional `x-api-key` (enforced only when
`API_KEY` is set). Every escrow endpoint is defensive: if the devnet isn't
running they report `connected: false` instead of crashing.

---

## Tests & coverage

```bash
npm test                                   # 39 contract tests
npm run test:gas   --workspace @chaincart/contracts   # gas-per-method table
npm run coverage   --workspace @chaincart/contracts   # solidity-coverage
npm run test:api                           # API unit tests
npm run test:api:e2e                       # API supertest e2e (13 specs)
npm run coverage:api                       # combined unit+e2e coverage
```

- **`Escrow.sol`: 100% lines, 100% functions, ~98% statements** (the one
  uncovered branch is an unreachable zero-amount transfer guard). The `mocks/`
  adversarial helpers are excluded from the report via `.solcover.js`.
- The adversarial suite proves the **`TransferFailed`** and **reentrancy-guard**
  paths that EOA-only happy-path tests can't reach.
- CI runs a gas report, coverage, and an advisory **Slither** static-analysis
  pass on every push.

Representative gas (optimizer on, 200 runs):

| Method | avg gas |
| --- | --- |
| `createOrder` | ~126,800 |
| `confirmReceived` | ~54,000 |
| `resolveDispute` | ~57,500 |
| `refund` | ~45,000 |
| `raiseDispute` | ~31,200 |

---

## The Escrow contract

`packages/contracts/contracts/Escrow.sol`

```solidity
function createOrder(address payable seller, uint64 autoReleaseDelay)
    external payable returns (uint256 orderId);   // buyer funds an order
function confirmReceived(uint256 orderId) external;  // buyer releases to seller
function autoRelease(uint256 orderId) external;      // seller claims after deadline
function refund(uint256 orderId) external;           // seller refunds buyer
function raiseDispute(uint256 orderId) external;     // buyer or seller escalates
function resolveDispute(uint256 orderId, bool releaseToSeller) external; // arbiter
```

Security choices: OpenZeppelin `ReentrancyGuard` on every fund-moving method,
`Ownable` for admin, checks-effects-interactions ordering (state written before
ETH is sent), a hard-capped platform fee, custom errors instead of revert
strings, and `order id 0` reserved as "unset".

Run the built-in end-to-end demo (fund → confirm → release, fee math asserted):

```bash
npm run demo --workspace @chaincart/contracts
```

---

## Project layout

```
chaincart/
├─ packages/contracts/
│  ├─ contracts/Escrow.sol
│  ├─ contracts/mocks/            # RevertingReceiver, ReentrantSeller (test doubles)
│  ├─ test/Escrow.test.ts         # 30 lifecycle + revert tests
│  ├─ test/Escrow.adversarial.test.ts   # TransferFailed, reentrancy, property tests
│  ├─ scripts/{deploy,seed,e2e-demo}.ts
│  └─ Dockerfile
├─ apps/api/
│  ├─ src/{catalog,orders,escrow,payments,shopify,common}/
│  ├─ test/app.e2e-spec.ts        # supertest end-to-end
│  └─ Dockerfile
├─ apps/storefront/
│  ├─ src/app/orders/[id]/        # order + escrow lifecycle page
│  ├─ src/components/EscrowLifecycle.tsx   # animated, role-aware panel
│  └─ Dockerfile
├─ docker-compose.yml             # one-command full stack
├─ .github/workflows/ci.yml
└─ package.json                   # npm workspaces root
```

---

## License

MIT © 2026 xj16. See [LICENSE](LICENSE).

> ChainCart is a demo. The contract is written to be mainnet-safe but has **not**
> been professionally audited — do not deploy it to a live network with real
> funds without an audit.
