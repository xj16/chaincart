import type { Metadata } from 'next';
import './globals.css';
import { CartProvider } from '@/lib/cart';
import { Header } from '@/components/Header';

export const metadata: Metadata = {
  title: 'ChainCart — Crypto checkout on a free local blockchain',
  description:
    'A demo storefront that checks out with ETH held in an on-chain escrow, with a Stripe test-mode fiat fallback.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <CartProvider>
          <Header />
          <main>{children}</main>
          <footer className="footer">
            <div className="container">
              ChainCart — MIT licensed demo by xj16. Runs entirely on a free local
              Hardhat devnet. No real money, no gas, no paid services.
            </div>
          </footer>
        </CartProvider>
      </body>
    </html>
  );
}
