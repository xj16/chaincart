'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { currentAccount } from '@/lib/wallet';
import type { EscrowStatus, OnChainOrder, Order } from '@/lib/types';

export default function OrdersPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [chainOrders, setChainOrders] = useState<OnChainOrder[]>([]);
  const [status, setStatus] = useState<EscrowStatus | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const list = await api.listOrders();
        if (active) setOrders(list);
      } catch {
        /* API offline */
      }
      try {
        const s = await api.escrowStatus();
        if (!active) return;
        setStatus(s);
        if (s.connected) {
          const acct = await currentAccount();
          const chain = await api.escrowOrders(acct ?? undefined);
          if (active) setChainOrders(chain);
        }
      } catch {
        /* devnet offline */
      } finally {
        if (active) setLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="container">
      <h1 style={{ marginTop: 28 }}>Orders</h1>

      {status && (
        <div style={{ marginBottom: 8 }}>
          {status.connected ? (
            <span className="status ok">
              <span className="dot" /> Escrow live · {status.orderCount} on-chain order(s) ·{' '}
              {status.escrowBalanceEth} ETH held
            </span>
          ) : (
            <span className="status warn">
              <span className="dot" /> Devnet offline — showing off-chain records only
            </span>
          )}
        </div>
      )}

      {/* Off-chain order book */}
      <div className="panel">
        <h3 style={{ marginTop: 0 }}>Your checkouts</h3>
        {orders.length === 0 ? (
          <p className="mono">
            {loaded ? 'No orders yet.' : 'Loading…'} Place one from the{' '}
            <Link href="/" style={{ color: 'var(--accent-2)' }}>
              shop
            </Link>
            .
          </p>
        ) : (
          orders.map((o) => (
            <Link className="order-row" href={`/orders/${o.id}`} key={o.id}>
              <div>
                <strong>{o.lines.map((l) => `${l.title}×${l.quantity}`).join(', ')}</strong>
                <div className="mono">{new Date(o.createdAt).toLocaleString()}</div>
              </div>
              <div className="order-row-right">
                <span className={`state-badge status-${o.status}`}>{o.status}</span>
                <span className="mono">{o.totalEth} ETH</span>
                {o.chainOrderId ? <span className="mono">#{o.chainOrderId}</span> : null}
              </div>
            </Link>
          ))
        )}
      </div>

      {/* Live on-chain activity */}
      {status?.connected && chainOrders.length > 0 && (
        <div className="panel">
          <h3 style={{ marginTop: 0 }}>On-chain escrow activity</h3>
          {chainOrders.map((o) => (
            <div className="order-row static" key={o.orderId}>
              <div>
                <strong>Escrow #{o.orderId}</strong>
                <div className="mono">
                  buyer {o.buyer.slice(0, 10)}… → seller {o.seller.slice(0, 10)}…
                </div>
              </div>
              <div className="order-row-right">
                <span className={`state-badge state-${o.state.toLowerCase()}`}>{o.state}</span>
                <span className="mono">{o.amountEth} ETH</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
