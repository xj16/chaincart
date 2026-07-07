'use client';

import Link from 'next/link';
import { useCart } from '@/lib/cart';

export function Header() {
  const { count } = useCart();
  return (
    <header className="site-header">
      <div className="container inner">
        <Link href="/" className="brand">
          <span className="logo">⛓</span>
          ChainCart
        </Link>
        <nav className="nav">
          <Link href="/">Shop</Link>
          <Link href="/orders">Orders</Link>
          <Link href="/cart" className="cart-pill">
            Cart
            <span className="count">{count}</span>
          </Link>
        </nav>
      </div>
    </header>
  );
}
