'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';
import { EscrowLifecycle } from '@/components/EscrowLifecycle';
import type { EscrowContractInfo, Order } from '@/lib/types';

export default function OrderDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;

  const [order, setOrder] = useState<Order | null>(null);
  const [contract, setContract] = useState<EscrowContractInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const o = await api.getOrder(id);
        if (!active) return;
        setOrder(o);
      } catch (err: any) {
        if (active) setError(err?.message ?? String(err));
      }
      try {
        const status = await api.escrowStatus();
        if (active && status.connected) {
          setContract(await api.escrowContract());
        }
      } catch {
        /* devnet offline — the panel just won't render */
      }
    })();
    return () => {
      active = false;
    };
  }, [id]);

  if (error) {
    return (
      <div className="container">
        <div className="panel">
          <div className="notice err">{error}</div>
          <Link href="/orders" className="btn ghost">
            Back to orders
          </Link>
        </div>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="container">
        <div className="panel">
          <span className="status">
            <span className="dot" /> loading order…
          </span>
        </div>
      </div>
    );
  }

  const usd = (order.totalUsdCents / 100).toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
  });

  return (
    <div className="container">
      <div style={{ marginTop: 24 }}>
        <Link href="/orders" className="mono">
          ← All orders
        </Link>
      </div>

      <div className="panel">
        <div className="escrow-head">
          <h1 style={{ margin: 0, fontSize: 24 }}>Order</h1>
          <span className={`state-badge status-${order.status}`}>{order.status}</span>
        </div>
        <div className="line">
          <span>Reference</span>
          <span className="mono">{order.id}</span>
        </div>
        <div className="line">
          <span>Placed</span>
          <span>{new Date(order.createdAt).toLocaleString()}</span>
        </div>
        {order.buyer && (
          <div className="line">
            <span>Buyer</span>
            <span className="mono">{order.buyer}</span>
          </div>
        )}
        {order.seller && (
          <div className="line">
            <span>Seller / merchant</span>
            <span className="mono">{order.seller}</span>
          </div>
        )}
        {order.txHash && (
          <div className="line">
            <span>Funding tx</span>
            <span className="mono">{order.txHash}</span>
          </div>
        )}
        {order.lines.map((l) => (
          <div className="line" key={l.productId}>
            <span>
              {l.title} × {l.quantity}
            </span>
            <span className="mono">{l.priceEth} ETH</span>
          </div>
        ))}
        <div className="totals">
          <span>Total</span>
          <span>
            {order.totalEth} ETH <span className="usd">≈ {usd}</span>
          </span>
        </div>
      </div>

      {order.chainOrderId && contract ? (
        <EscrowLifecycle chainOrderId={order.chainOrderId} contract={contract} />
      ) : order.chainOrderId ? (
        <div className="panel">
          <div className="notice info">
            This order is funded on-chain (#{order.chainOrderId}) but the devnet is not reachable
            right now, so the live escrow panel is unavailable.
          </div>
        </div>
      ) : (
        <div className="panel">
          <div className="notice info">
            This order was paid via the fiat fallback — there is no on-chain escrow to manage.
          </div>
        </div>
      )}
    </div>
  );
}
