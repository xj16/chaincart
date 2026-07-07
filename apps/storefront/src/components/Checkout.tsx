'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useCart } from '@/lib/cart';
import { api } from '@/lib/api';
import { connectWallet, DEMO_SELLER, fundEscrow, hasWallet } from '@/lib/wallet';
import type { EscrowContractInfo } from '@/lib/types';

type Phase =
  | 'idle'
  | 'creating-order'
  | 'awaiting-wallet'
  | 'funding'
  | 'linking'
  | 'done-onchain'
  | 'redirecting-fiat'
  | 'done-fiat'
  | 'error';

export function Checkout() {
  const { lines, totalEth, clear } = useCart();
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [account, setAccount] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [chainOrderId, setChainOrderId] = useState<number | null>(null);
  const [orderRef, setOrderRef] = useState<string | null>(null);
  const [seller, setSeller] = useState<string | null>(null);
  const [escrow, setEscrow] = useState<
    { connected: boolean; contract?: EscrowContractInfo } | null
  >(null);

  const walletAvailable = hasWallet();

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const status = await api.escrowStatus();
        if (!active) return;
        if (status.connected) {
          const contract = await api.escrowContract();
          setEscrow({ connected: true, contract });
        } else {
          setEscrow({ connected: false });
        }
      } catch {
        if (active) setEscrow({ connected: false });
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const items = lines.map((l) => ({ productId: l.product.id, quantity: l.quantity }));

  async function payWithCrypto() {
    setError(null);
    try {
      if (!escrow?.contract) {
        throw new Error(
          'Escrow contract is not deployed. Start the devnet and run `npm run deploy:local`.',
        );
      }

      setPhase('awaiting-wallet');
      const acct = await connectWallet();
      setAccount(acct);

      setPhase('creating-order');
      const order = await api.createOrder(items, acct);
      setOrderRef(order.id);

      // Fund the escrow against the order's resolved merchant (per-product
      // seller), falling back to the demo seller only if none is set.
      const sellerAddr = order.seller ?? DEMO_SELLER;
      setSeller(sellerAddr);

      setPhase('funding');
      const { chainOrderId: cid, txHash: hash } = await fundEscrow(
        escrow.contract,
        totalEth,
        sellerAddr,
      );
      setTxHash(hash);
      setChainOrderId(cid);

      setPhase('linking');
      await api.linkChainOrder(order.id, cid, hash);

      setPhase('done-onchain');
      clear();
    } catch (err: any) {
      setError(err?.message ?? String(err));
      setPhase('error');
    }
  }

  async function payWithCard() {
    setError(null);
    try {
      setPhase('creating-order');
      const order = await api.createOrder(items);

      setPhase('redirecting-fiat');
      const session = await api.fiatCheckout(order.id);
      clear();

      if (session.mode === 'mock') {
        // No Stripe key: the API marked it paid instantly for the demo.
        setPhase('done-fiat');
      } else {
        // Real test-mode session: hand off to Stripe Checkout.
        window.location.href = session.url;
      }
    } catch (err: any) {
      setError(err?.message ?? String(err));
      setPhase('error');
    }
  }

  const busy =
    phase === 'creating-order' ||
    phase === 'awaiting-wallet' ||
    phase === 'funding' ||
    phase === 'linking' ||
    phase === 'redirecting-fiat';

  if (phase === 'done-onchain') {
    return (
      <div className="panel">
        <div className="notice ok">Payment escrowed on-chain. 🎉</div>
        <p>
          Your ETH is locked in the ChainCart escrow contract. Confirm delivery to
          release it to the seller (minus the platform fee), raise a dispute to the
          arbiter, or let it auto-release after 7 days — all from the order page.
        </p>
        <div className="line">
          <span>On-chain order id</span>
          <strong>#{chainOrderId}</strong>
        </div>
        <div className="line">
          <span>Transaction</span>
          <span className="mono">{txHash}</span>
        </div>
        <div className="line">
          <span>Buyer</span>
          <span className="mono">{account}</span>
        </div>
        <div className="line">
          <span>Seller</span>
          <span className="mono">{seller}</span>
        </div>
        {orderRef && (
          <Link href={`/orders/${orderRef}`} className="btn accent2 block" style={{ marginTop: 16 }}>
            Manage this escrow order →
          </Link>
        )}
      </div>
    );
  }

  if (phase === 'done-fiat') {
    return (
      <div className="panel">
        <div className="notice ok">Order paid via the Stripe test fallback. 🎉</div>
        <p>
          No wallet was needed — this used the mock/test fiat path, so no real
          money moved. In a store with a Stripe test key you would have been sent
          to a hosted Checkout page (test card 4242 4242 4242 4242).
        </p>
      </div>
    );
  }

  return (
    <div className="panel">
      <h2 style={{ marginTop: 0 }}>Checkout</h2>

      <div style={{ marginBottom: 14 }}>
        {escrow === null ? (
          <span className="status">
            <span className="dot" /> checking devnet…
          </span>
        ) : escrow.connected ? (
          <span className="status ok">
            <span className="dot" /> Escrow devnet connected
          </span>
        ) : (
          <span className="status warn">
            <span className="dot" /> Devnet offline — use the card fallback
          </span>
        )}
      </div>

      <div className="steps">
        <div className="step">
          <span className="num">1</span>
          <h4>Connect wallet</h4>
          <p>Approve the account in MetaMask on the local 31337 network.</p>
        </div>
        <div className="step">
          <span className="num">2</span>
          <h4>Fund escrow</h4>
          <p>{totalEth} ETH is locked in the contract, not sent to the seller.</p>
        </div>
        <div className="step">
          <span className="num">3</span>
          <h4>Release on delivery</h4>
          <p>
            Manage the escrow from the order page: confirm receipt to release, or
            dispute to the arbiter.
          </p>
        </div>
      </div>

      {error && <div className="notice err">{error}</div>}

      {busy && (
        <div className="notice info">
          <span className="spinner" />
          {phase === 'awaiting-wallet' && 'Waiting for wallet approval…'}
          {phase === 'creating-order' && 'Creating order…'}
          {phase === 'funding' && 'Funding escrow on-chain…'}
          {phase === 'linking' && 'Linking on-chain order…'}
          {phase === 'redirecting-fiat' && 'Preparing checkout…'}
        </div>
      )}

      <button
        className="btn accent2 block"
        onClick={payWithCrypto}
        disabled={busy || !escrow?.connected || !walletAvailable}
      >
        Pay {totalEth} ETH with escrow
      </button>
      {!walletAvailable && (
        <p className="mono" style={{ marginTop: 8 }}>
          No injected wallet detected — install MetaMask to use the crypto path.
        </p>
      )}

      <div className="divider">or</div>

      <button className="btn secondary block" onClick={payWithCard} disabled={busy}>
        Pay with card (Stripe test mode)
      </button>
    </div>
  );
}
