# ⛓ ChainCart

**Crypto checkout on a free local blockchain.**

ChainCart is a complete, end-to-end e-commerce demo where a shopper pays in ETH
and the money is held by a **Solidity escrow smart contract** until the order is
delivered — with a **Stripe test-mode fiat fallback** for shoppers who don't
have a wallet. The whole thing runs on a **free local Hardhat devnet** (chain id
`31337`): no faucet, no real gas, no paid API keys, no cloud account.

It's a monorepo of three real, working pieces:

| Package | Stack | What it does |
| --- | --- | --- |
| `packages/contracts` | Solidity 0.8.24, Hardhat, OpenZeppelin, TypeScript | The `Escrow` contract + full test suite + deploy script |
| `apps/api` | NestJS, Node.js, ethers, Stripe | REST API: catalog, orders, on-chain escrow reads, Stripe test payments, Shopify webhooks |
| `apps/storefront` | Next.js 14, React 18, ethers | Storefront: catalog, cart, wallet-based escrow checkout, fiat fallback |

---

## Why

Most "crypto checkout" demos either (a) require a paid testnet faucet and a real
wallet with real gas, or (b) are a single smart contract with no product around
it. ChainCart is the opposite: a genuinely runnable storefront, backend, and
smart contract that you can spin up in two terminals **for free**, click through
a real escrow purchase, and read the on-chain state back through a typed API.

The escrow is the interesting bit. Instead of the buyer paying the seller
directly, funds are locked in the contract and only released when:

- the **buyer confirms delivery** (funds go to the seller minus a platform fee), or
- the **auto-release deadline** passes (protects the seller from silent buyers), or
- an **arbiter resolves a dispute** either way, or
- the **seller refunds** the buyer in full.

---

## Features

- **Real escrow smart contract** with buyer confirmation, seller refunds,
  auto-release timeout, arbiter dispute resolution, a capped platform fee, and
  withdrawable accrued fees. Uses OpenZeppelin `ReentrancyGuard` + `Ownable`,
  custom errors, and checks-effects-interactions ordering.
- **30 passing Hardhat tests** covering the full lifecycle and every revert path.
- **NestJS API** with validated DTOs, an in-memory order book, on-chain escrow
  reads via ethers, a Stripe **test-mode** checkout (graceful mock when no key),
  and a Shopify webhook receiver with real HMAC-SHA256 signature verification.
- **Next.js + React storefront** with a persistent cart, a wallet-driven escrow
  checkout that decodes the `OrderCreated` event to link the on-chain order, and
  a one-click fiat fallback.
- **100% free & offline**: with no environment variables set, the storefront,
  API, and devnet run entirely locally. No wallet? Use the mock fiat path.
- **Postman collection** for every endpoint, **GitHub Actions CI** that builds
  and tests all three packages, MIT licensed.

---

## Architecture

```
  Browser (Next.js + React)
        │  1. create order (off-chain record)          ┌───────────────────────┐
        ├─────────────────────────────────────────────▶│   NestJS API (4000)   │
        │                                               │  orders / catalog     │
        │  2. connect wallet, createOrder{value}        │  escrow reads (ethers)│
        │     ─── funds ETH into escrow ───┐            │  stripe test / mock   │
        ▼                                  ▼            │  shopify webhooks     │
  ┌───────────────┐   JSON-RPC 8545  ┌──────────────┐  └───────────┬───────────┘
  │  MetaMask /   │─────────────────▶│ Hardhat devnet│              │ reads
  │  injected EIP │                  │  Escrow.sol   │◀─────────────┘
  └───────────────┘                  │  (31337)      │
                                     └──────────────┘
        3. buyer confirms receipt → contract releases to seller (minus fee)
```

The API and storefront share the same product catalog. The **source of truth for
money is the on-chain escrow**; the API's order book is just an off-chain record
that links to a `chainOrderId`.

---

## Tech stack

Solidity · Hardhat · OpenZeppelin · TypeScript · Next.js · React · NestJS ·
Node.js · ethers v6 · Stripe (test mode) · Shopify (dev-store webhooks) ·
GitHub Actions.

---

## Prerequisites

- **Node.js 20+** and **npm 10+**
- (Optional) **MetaMask** or any injected EIP-1193 wallet, to use the crypto
  checkout path. Without one you can still use the fiat fallback.

No Docker, no database, no API keys required.

---

## Quick start

```bash
# 1. Install everything (npm workspaces installs all three packages)
npm install

# 2. Compile the contracts and run the tests
npm run compile
npm test            # 30 passing

# 3. In terminal A: start the free local devnet
npm run node        # Hardhat JSON-RPC at http://127.0.0.1:8545 (chain 31337)

# 4. In terminal B: deploy the escrow to the devnet
npm run deploy:local
# writes packages/contracts/deployments/localhost.json (address + ABI)

# 5. In terminal C: start the API
npm run dev:api     # http://localhost:4000/api

# 6. In terminal D: start the storefront
npm run dev:storefront   # http://localhost:3000
```

Open http://localhost:3000, add items to the cart, and check out.

### Trying the crypto path with MetaMask

1. Add a network in MetaMask: RPC `http://127.0.0.1:8545`, chain id `31337`.
2. Import one of the Hardhat test accounts printed by `npm run node` (they're
   pre-funded with 10000 test ETH — publicly known keys, devnet only).
3. Hit **Pay with escrow** in the cart. Approve the transaction. Your ETH is now
   locked in the contract, and the storefront shows the on-chain order id + tx
   hash.

### Trying the fiat path

Click **Pay with card**. With no Stripe key configured this uses a free mock
that marks the order paid instantly. To use real Stripe **test mode**, set
`STRIPE_SECRET_KEY=sk_test_...` in `apps/api/.env` and you'll be redirected to a
hosted Stripe Checkout page (test card `4242 4242 4242 4242`). Live keys are
rejected on purpose — this project never moves real money.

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

Order lifecycle:

```
AWAITING_PAYMENT ─create─▶ FUNDED ─confirm──────▶ COMPLETE
                              │ ├─refund────────▶ REFUNDED
                              │ ├─raiseDispute─▶ DISPUTED ─resolve─▶ COMPLETE / REFUNDED
                              └─autoRelease────▶ COMPLETE   (after deadline)
```

Security choices: OpenZeppelin `ReentrancyGuard` on every fund-moving method,
`Ownable` for admin, checks-effects-interactions ordering (state is written
before ETH is sent), a hard-capped platform fee (`MAX_FEE_BPS = 10%`), custom
errors instead of revert strings, and `order id 0` reserved as "unset".

Run the built-in end-to-end demo (fund → confirm → release, with fee math
asserted):

```bash
npm run demo --workspace @chaincart/contracts
```

---

## API reference

Base URL: `http://localhost:4000/api`. Import
[`postman/ChainCart.postman_collection.json`](postman/ChainCart.postman_collection.json)
for ready-made requests.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/health` | Liveness check |
| GET | `/products` | List the catalog |
| GET | `/products/:id` | One product |
| POST | `/orders` | Create an off-chain order from cart items |
| GET | `/orders` / `/orders/:id` | List / fetch orders |
| POST | `/orders/:id/link-chain` | Link an order to its on-chain escrow id + tx |
| POST | `/orders/:id/cancel` | Cancel an order |
| GET | `/escrow/status` | Devnet + contract connectivity |
| GET | `/escrow/contract` | Address + ABI for wallet transactions |
| GET | `/escrow/orders/:id` | Read an on-chain order (buyer/seller/amount/state) |
| GET | `/payments/status` | Stripe test vs. mock mode |
| POST | `/payments/checkout` | Create a fiat checkout session |
| POST | `/payments/webhook` | Stripe webhook receiver (test mode) |
| GET | `/shopify/status` | Shopify integration status |
| POST | `/shopify/webhooks/orders-create` | HMAC-verified Shopify order webhook |

Every method is defensive: if the devnet isn't running the escrow endpoints
report `connected: false` instead of crashing, so the storefront stays usable.

---

## Project layout

```
chaincart/
├─ packages/
│  └─ contracts/            # Hardhat + Solidity escrow
│     ├─ contracts/Escrow.sol
│     ├─ test/Escrow.test.ts        # 30 tests
│     ├─ scripts/deploy.ts          # writes deployments/<network>.json
│     └─ scripts/e2e-demo.ts        # smoke test of the full flow
├─ apps/
│  ├─ api/                  # NestJS API
│  │  └─ src/{catalog,orders,escrow,payments,shopify}/
│  └─ storefront/           # Next.js + React
│     └─ src/{app,components,lib}/
├─ postman/                 # Postman collection
├─ .github/workflows/ci.yml # builds + tests all three packages
└─ package.json             # npm workspaces root
```

---

## Continuous integration

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs three jobs on every
push and PR:

1. **Contracts** — `npm ci`, `npm run compile`, `npm test`, and the e2e demo.
2. **API** — `npm ci`, build, and Jest tests.
3. **Storefront** — `npm ci` and `next build`.

---

## Scripts (from the repo root)

| Command | Description |
| --- | --- |
| `npm run compile` | Compile the contracts |
| `npm test` | Run the contract test suite |
| `npm run node` | Start the local Hardhat devnet |
| `npm run deploy:local` | Deploy the escrow to the devnet |
| `npm run dev:api` | Start the NestJS API in watch mode |
| `npm run dev:storefront` | Start the Next.js storefront |
| `npm run build:api` / `build:storefront` | Production builds |

---

## License

MIT © 2026 xj16. See [LICENSE](LICENSE).

> ChainCart is a demo. The contract is written to be mainnet-safe but has **not**
> been professionally audited — do not deploy it to a live network with real
> funds without an audit.
