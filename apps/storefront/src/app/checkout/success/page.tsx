'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

function SuccessInner() {
  const params = useSearchParams();
  const sessionId = params.get('session_id');
  const mock = params.get('mock');

  return (
    <div className="container">
      <div className="panel" style={{ marginTop: 40 }}>
        <div className="notice ok">Payment complete. Thank you! 🎉</div>
        <p>
          {mock
            ? 'This was the mock fiat path — no Stripe key was configured, so no real money moved.'
            : 'Your Stripe test-mode payment succeeded. No real money moved.'}
        </p>
        {sessionId && (
          <div className="line">
            <span>Session</span>
            <span className="mono">{sessionId}</span>
          </div>
        )}
        <Link href="/" className="btn" style={{ marginTop: 16 }}>
          Back to shop
        </Link>
      </div>
    </div>
  );
}

export default function CheckoutSuccessPage() {
  return (
    <Suspense fallback={<div className="container" style={{ padding: 40 }}>Loading…</div>}>
      <SuccessInner />
    </Suspense>
  );
}
