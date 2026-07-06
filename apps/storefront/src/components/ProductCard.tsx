'use client';

import { useCart } from '@/lib/cart';
import type { Product } from '@/lib/types';

export function ProductCard({ product }: { product: Product }) {
  const { add } = useCart();
  const usd = (product.priceUsdCents / 100).toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
  });

  return (
    <article className="card">
      <div className="emoji" aria-hidden>
        {product.image}
      </div>
      <div className="tags">
        {product.tags.map((t) => (
          <span key={t} className="tag">
            {t}
          </span>
        ))}
      </div>
      <h3>{product.title}</h3>
      <p>{product.description}</p>
      <div className="price-row">
        <span className="price-eth">{product.priceEth} ETH</span>
        <span className="price-usd">≈ {usd}</span>
      </div>
      <button className="btn block" onClick={() => add(product)}>
        Add to cart
      </button>
    </article>
  );
}
