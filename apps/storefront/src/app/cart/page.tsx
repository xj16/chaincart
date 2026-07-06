'use client';

import Link from 'next/link';
import { useCart } from '@/lib/cart';
import { Checkout } from '@/components/Checkout';

export default function CartPage() {
  const { lines, setQty, remove, totalEth, totalUsdCents } = useCart();

  if (!lines.length) {
    return (
      <div className="container">
        <div className="panel empty">
          <h2>Your cart is empty</h2>
          <p>Add a few blockchain trinkets to get started.</p>
          <Link href="/" className="btn">
            Browse the shop
          </Link>
        </div>
      </div>
    );
  }

  const usd = (totalUsdCents / 100).toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
  });

  return (
    <div className="container">
      <h1 style={{ marginTop: 28 }}>Your cart</h1>

      <div className="panel">
        {lines.map(({ product, quantity }) => (
          <div className="line" key={product.id}>
            <div className="meta">
              <span className="emoji" aria-hidden>
                {product.image}
              </span>
              <div>
                <strong>{product.title}</strong>
                <div className="mono">{product.priceEth} ETH each</div>
              </div>
            </div>
            <div className="qty">
              <button onClick={() => setQty(product.id, quantity - 1)} aria-label="decrease">
                −
              </button>
              <span>{quantity}</span>
              <button onClick={() => setQty(product.id, quantity + 1)} aria-label="increase">
                +
              </button>
              <button
                className="btn ghost"
                style={{ marginLeft: 10, padding: '6px 10px' }}
                onClick={() => remove(product.id)}
              >
                Remove
              </button>
            </div>
          </div>
        ))}

        <div className="totals">
          <span>Total</span>
          <span>
            {totalEth} ETH <span className="usd">≈ {usd}</span>
          </span>
        </div>
      </div>

      <Checkout />
    </div>
  );
}
