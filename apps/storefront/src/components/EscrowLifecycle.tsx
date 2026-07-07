'use client';

import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import type { EscrowContractInfo, EscrowState, OnChainOrder } from '@/lib/types';
import {
  autoRelease,
  confirmReceived,
  connectWallet,
  currentAccount,
  hasWallet,
  raiseDispute,
  refundOrder,
  resolveDispute,
  roleFor,
  type Role,
} from '@/lib/wallet';

/** The five escrow states in lifecycle order for the animated rail. */
const RAIL: { key: EscrowState; label: string }[] = [
  { key: 'AWAITING_PAYMENT', label: 'Awaiting' },
  { key: 'FUNDED', label: 'Funded' },
  { key: 'COMPLETE', label: 'Complete' },
];

const TERMINALS: Record<string, { label: string; tone: string }> = {
  COMPLETE: { label: 'Released to seller', tone: 'ok' },
  REFUNDED: { label: 'Refunded to buyer', tone: 'warn' },
  DISPUTED: { label: 'In dispute — arbiter to resolve', tone: 'hot' },
};

function fmtCountdown(seconds: number): string {
  if (seconds <= 0) return 'reached';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  return `${m}m ${s}s`;
}

interface Props {
  chainOrderId: number;
  contract: EscrowContractInfo;
}

/**
 * Live, role-aware escrow control panel. Polls the on-chain order via the API,
 * renders an animated lifecycle rail + fee split, and exposes exactly the
 * actions the connected wallet is allowed to take for its role in this order.
 */
export function EscrowLifecycle({ chainOrderId, contract }: Props) {
  const [order, setOrder] = useState<OnChainOrder | null>(null);
  const [account, setAccount] = useState<string | null>(null);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastTx, setLastTx] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  async function refresh() {
    try {
      const o = await api.escrowOrder(chainOrderId);
      setOrder(o);
      setLoadError(null);
    } catch (err: any) {
      setLoadError(err?.message ?? String(err));
    }
  }

  // Initial load + poll every 4s so the panel tracks on-chain truth live.
  useEffect(() => {
    let active = true;
    (async () => {
      setAccount(await currentAccount());
      await refresh();
    })();
    const poll = setInterval(() => {
      if (active) refresh();
    }, 4000);
    return () => {
      active = false;
      clearInterval(poll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chainOrderId]);

  // 1s tick drives the auto-release countdown.
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);

  const role: Role = useMemo(
    () => (order ? roleFor(account, order, contract.arbiter) : 'observer'),
    [account, order, contract.arbiter],
  );

  const countdownSecs = order && order.autoReleaseAt ? order.autoReleaseAt - now : 0;
  const autoReleaseReached = Boolean(order?.autoReleaseAt) && countdownSecs <= 0;

  async function run(label: string, fn: () => Promise<string>) {
    setError(null);
    setBusy(label);
    try {
      if (!account) setAccount(await connectWallet());
      const hash = await fn();
      setLastTx(hash);
      await refresh();
    } catch (err: any) {
      // ethers wraps the revert reason; surface the useful bit.
      setError(err?.shortMessage ?? err?.reason ?? err?.message ?? String(err));
    } finally {
      setBusy(null);
    }
  }

  if (loadError && !order) {
    return (
      <div className="panel">
        <div className="notice err">Could not read on-chain order #{chainOrderId}: {loadError}</div>
      </div>
    );
  }
  if (!order) {
    return (
      <div className="panel">
        <span className="status">
          <span className="dot" /> reading order #{chainOrderId} from chain…
        </span>
      </div>
    );
  }

  const state = order.state;
  const activeIdx = RAIL.findIndex((r) => r.key === state);
  // FUNDED sits at index 1; terminal states light the whole rail.
  const litUpTo =
    state === 'COMPLETE' || state === 'REFUNDED' || state === 'DISPUTED'
      ? RAIL.length
      : activeIdx + 1;

  const terminal = TERMINALS[state];
  const feePct = contract.feeBps / 100;

  return (
    <div className="panel escrow-panel">
      <div className="escrow-head">
        <div>
          <h3 style={{ margin: 0 }}>Escrow order #{order.orderId}</h3>
          <span className={`role-chip role-${role}`}>you are the {role}</span>
        </div>
        <span className={`state-badge state-${state.toLowerCase()}`}>{state}</span>
      </div>

      {/* Animated lifecycle rail */}
      <div className="rail" role="img" aria-label={`Lifecycle: ${state}`}>
        {RAIL.map((node, i) => {
          const lit = i < litUpTo;
          const isActive = i === activeIdx && state === 'FUNDED';
          return (
            <div className="rail-node" key={node.key}>
              <span className={`rail-dot ${lit ? 'lit' : ''} ${isActive ? 'active' : ''}`} />
              <span className={`rail-label ${lit ? 'lit' : ''}`}>{node.label}</span>
              {i < RAIL.length - 1 && <span className={`rail-line ${i + 1 < litUpTo ? 'lit' : ''}`} />}
            </div>
          );
        })}
      </div>

      {terminal && state !== 'COMPLETE' && (
        <div className={`notice ${terminal.tone === 'ok' ? 'ok' : terminal.tone === 'warn' ? 'info' : 'err'}`}>
          {terminal.label}
        </div>
      )}

      {/* Money split visualization */}
      <div className="split">
        <div className="split-row">
          <span>Escrowed</span>
          <strong>{order.amountEth} ETH</strong>
        </div>
        <div className="split-bar">
          <span
            className="split-payout"
            style={{ width: `${100 - feePct}%` }}
            title={`Seller payout ${order.payoutEth} ETH`}
          />
          <span className="split-fee" style={{ width: `${feePct}%` }} title={`Fee ${order.feeEth} ETH`} />
        </div>
        <div className="split-legend">
          <span>
            <i className="dot-payout" /> Seller payout {order.payoutEth} ETH
          </span>
          <span>
            <i className="dot-fee" /> Platform fee {order.feeEth} ETH ({feePct}%)
          </span>
        </div>
      </div>

      <div className="kv">
        <div>
          <span>Buyer</span>
          <code className="mono">{order.buyer}</code>
        </div>
        <div>
          <span>Seller</span>
          <code className="mono">{order.seller}</code>
        </div>
        {order.autoReleaseAt > 0 && state === 'FUNDED' && (
          <div>
            <span>Auto-release</span>
            <code className="mono">
              {autoReleaseReached ? 'window elapsed — seller may claim' : `in ${fmtCountdown(countdownSecs)}`}
            </code>
          </div>
        )}
      </div>

      {/* Role-aware actions */}
      {state === 'FUNDED' && (
        <div className="actions">
          {role === 'buyer' && (
            <>
              <button
                className="btn accent2"
                disabled={!!busy}
                onClick={() => run('confirm', () => confirmReceived(contract, order.orderId))}
              >
                {busy === 'confirm' ? <span className="spinner" /> : null}
                Confirm receipt
              </button>
              <button
                className="btn ghost"
                disabled={!!busy}
                onClick={() => run('dispute', () => raiseDispute(contract, order.orderId))}
              >
                {busy === 'dispute' ? <span className="spinner" /> : null}
                Raise dispute
              </button>
            </>
          )}
          {role === 'seller' && (
            <>
              <button
                className="btn secondary"
                disabled={!!busy}
                onClick={() => run('refund', () => refundOrder(contract, order.orderId))}
              >
                {busy === 'refund' ? <span className="spinner" /> : null}
                Refund buyer
              </button>
              <button
                className="btn"
                disabled={!!busy || !autoReleaseReached}
                title={autoReleaseReached ? '' : 'Enabled once the auto-release window elapses'}
                onClick={() => run('auto', () => autoRelease(contract, order.orderId))}
              >
                {busy === 'auto' ? <span className="spinner" /> : null}
                Auto-release {autoReleaseReached ? '' : `(${fmtCountdown(countdownSecs)})`}
              </button>
              <button
                className="btn ghost"
                disabled={!!busy}
                onClick={() => run('dispute', () => raiseDispute(contract, order.orderId))}
              >
                Raise dispute
              </button>
            </>
          )}
          {role !== 'buyer' && role !== 'seller' && (
            <p className="mono">
              Connect the buyer or seller wallet to act on this order. Arbiter actions appear once
              a dispute is raised.
            </p>
          )}
        </div>
      )}

      {state === 'DISPUTED' && (
        <div className="actions">
          {role === 'arbiter' ? (
            <>
              <button
                className="btn accent2"
                disabled={!!busy}
                onClick={() => run('resolve-seller', () => resolveDispute(contract, order.orderId, true))}
              >
                {busy === 'resolve-seller' ? <span className="spinner" /> : null}
                Resolve → release to seller
              </button>
              <button
                className="btn secondary"
                disabled={!!busy}
                onClick={() => run('resolve-buyer', () => resolveDispute(contract, order.orderId, false))}
              >
                {busy === 'resolve-buyer' ? <span className="spinner" /> : null}
                Resolve → refund buyer
              </button>
            </>
          ) : (
            <p className="mono">
              Awaiting the arbiter ({contract.arbiter.slice(0, 10)}…) to resolve this dispute.
            </p>
          )}
        </div>
      )}

      {(state === 'COMPLETE' || state === 'REFUNDED') && (
        <div className="notice ok">
          {state === 'COMPLETE'
            ? `Settled. ${order.payoutEth} ETH released to the seller, ${order.feeEth} ETH kept as platform fee.`
            : `Refunded. ${order.amountEth} ETH returned to the buyer in full.`}
        </div>
      )}

      {error && <div className="notice err">{error}</div>}
      {lastTx && (
        <div className="line">
          <span>Last action tx</span>
          <span className="mono">{lastTx}</span>
        </div>
      )}
      {!hasWallet() && (
        <p className="mono" style={{ marginTop: 10 }}>
          No injected wallet detected — connect MetaMask on the local 31337 network to act on this
          order.
        </p>
      )}
    </div>
  );
}
