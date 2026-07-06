export interface Product {
  id: string;
  title: string;
  description: string;
  /** Price in ETH, as a decimal string (kept as string to avoid float drift). */
  priceEth: string;
  /** Fiat price in USD cents, used by the Stripe test-mode fallback. */
  priceUsdCents: number;
  image: string;
  tags: string[];
}

/**
 * A small, static demo catalog. In a real deployment this would live in a
 * database or be synced from Shopify; here it is shared verbatim between the
 * API and the storefront so the whole demo runs with zero external services.
 */
export const PRODUCTS: Product[] = [
  {
    id: 'chain-tee',
    title: 'ChainCart Tee',
    description:
      'Heavyweight organic-cotton tee with the ChainCart block logo. Pay in ETH, held in escrow until it lands.',
    priceEth: '0.01',
    priceUsdCents: 2900,
    image: '👕',
    tags: ['apparel', 'bestseller'],
  },
  {
    id: 'node-mug',
    title: 'Full Node Mug',
    description:
      '350ml ceramic mug for validators who never sleep. Dishwasher safe, consensus optional.',
    priceEth: '0.005',
    priceUsdCents: 1500,
    image: '☕',
    tags: ['home'],
  },
  {
    id: 'ledger-notebook',
    title: 'Ledger Notebook',
    description:
      'Dot-grid A5 notebook with a lay-flat binding. For jotting down seed phrases you should NOT jot down.',
    priceEth: '0.008',
    priceUsdCents: 2200,
    image: '📓',
    tags: ['stationery'],
  },
  {
    id: 'hardhat-cap',
    title: 'Hardhat Cap',
    description:
      'Six-panel dad cap with an embroidered hard hat. Ships worldwide, refunded if it gets stuck at customs.',
    priceEth: '0.012',
    priceUsdCents: 3400,
    image: '🧢',
    tags: ['apparel'],
  },
  {
    id: 'gas-candle',
    title: 'Low Gas Candle',
    description:
      'Soy candle that smells vaguely of 12 gwei and optimism. 40-hour burn time.',
    priceEth: '0.006',
    priceUsdCents: 1800,
    image: '🕯️',
    tags: ['home', 'new'],
  },
  {
    id: 'genesis-sticker',
    title: 'Genesis Sticker Pack',
    description:
      'Twelve die-cut vinyl stickers celebrating block zero. Weatherproof, laptop-approved.',
    priceEth: '0.002',
    priceUsdCents: 800,
    image: '🩹',
    tags: ['accessories', 'bestseller'],
  },
];

export function findProduct(id: string): Product | undefined {
  return PRODUCTS.find((p) => p.id === id);
}
