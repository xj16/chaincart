import Link from 'next/link';

export default function CheckoutCancelPage() {
  return (
    <div className="container">
      <div className="panel" style={{ marginTop: 40 }}>
        <div className="notice err">Checkout cancelled.</div>
        <p>No charge was made. Your cart is still waiting for you.</p>
        <Link href="/cart" className="btn" style={{ marginTop: 16 }}>
          Return to cart
        </Link>
      </div>
    </div>
  );
}
