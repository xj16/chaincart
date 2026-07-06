'use client';

import { useEffect, useState } from 'react';
import { ProductCard } from '@/components/ProductCard';
import { api } from '@/lib/api';
import { FALLBACK_PRODUCTS } from '@/lib/fallback-catalog';
import type { Product } from '@/lib/types';

export default function HomePage() {
  const [products, setProducts] = useState<Product[]>(FALLBACK_PRODUCTS);
  const [source, setSource] = useState<'api' | 'fallback'>('fallback');

  useEffect(() => {
    let active = true;
    api
      .listProducts()
      .then((list) => {
        if (active && list.length) {
          setProducts(list);
          setSource('api');
        }
      })
      .catch(() => {
        // API offline — keep the bundled catalog.
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="container">
      <section className="hero">
        <h1>Crypto checkout on a free local blockchain</h1>
        <p>
          Fill your cart, pay in ETH, and let a Solidity escrow contract hold the
          funds until your order lands. No faucet, no gas, no paid services — it
          all runs on a local Hardhat devnet. No wallet? Pay with a Stripe test
          card instead.
        </p>
        <div className="badges">
          <span className="badge">Solidity + Hardhat escrow</span>
          <span className="badge">Next.js + React</span>
          <span className="badge">NestJS API</span>
          <span className="badge">Stripe test fallback</span>
          <span className="badge">
            Catalog source: {source === 'api' ? 'live API' : 'bundled'}
          </span>
        </div>
      </section>

      <section className="grid">
        {products.map((p) => (
          <ProductCard key={p.id} product={p} />
        ))}
      </section>
    </div>
  );
}
