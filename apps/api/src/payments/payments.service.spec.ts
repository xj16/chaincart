import { PaymentsService } from './payments.service';
import { OrdersService } from '../orders/orders.service';

describe('PaymentsService (mock mode)', () => {
  let orders: OrdersService;
  let payments: PaymentsService;

  beforeEach(() => {
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
    orders = new OrdersService();
    payments = new PaymentsService(orders);
  });

  it('is disabled (mock) when no Stripe key is set', () => {
    expect(payments.enabled).toBe(false);
  });

  it('creates a mock checkout session and marks the order paid_fiat', async () => {
    const order = orders.create({ items: [{ productId: 'chain-tee', quantity: 1 }] });
    const session = await payments.createCheckoutSession(order.id);

    expect(session.mode).toBe('mock');
    expect(session.amountUsdCents).toBe(2900);
    expect(session.url).toContain('mock=1');
    expect(orders.findOne(order.id).status).toBe('paid_fiat');
  });

  it('applies a checkout.session.completed webhook to the referenced order', () => {
    const order = orders.create({ items: [{ productId: 'node-mug', quantity: 1 }] });
    const raw = Buffer.from(
      JSON.stringify({
        type: 'checkout.session.completed',
        data: { object: { id: 'sess_webhook', client_reference_id: order.id } },
      }),
    );

    const res = payments.handleWebhook(raw);
    expect(res.received).toBe(true);
    expect(res.type).toBe('checkout.session.completed');
    expect(orders.findOne(order.id).status).toBe('paid_fiat');
  });

  it('ignores a webhook for an unknown order without throwing', () => {
    const raw = Buffer.from(
      JSON.stringify({
        type: 'checkout.session.completed',
        data: { object: { id: 'sess_x', client_reference_id: 'does-not-exist' } },
      }),
    );
    expect(() => payments.handleWebhook(raw)).not.toThrow();
  });

  it('tolerates an unparseable webhook body', () => {
    const res = payments.handleWebhook(Buffer.from('not json'));
    expect(res.received).toBe(true);
  });

  it('refuses a live Stripe key and falls back to mock', () => {
    process.env.STRIPE_SECRET_KEY = 'sk_live_shouldnotbeused';
    const svc = new PaymentsService(orders);
    expect(svc.enabled).toBe(false);
  });
});
