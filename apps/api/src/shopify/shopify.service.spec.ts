import { UnauthorizedException } from '@nestjs/common';
import { createHmac } from 'crypto';
import { ShopifyService } from './shopify.service';

describe('ShopifyService', () => {
  const SECRET = 'shpss_test_secret';

  function sign(body: Buffer, secret = SECRET): string {
    return createHmac('sha256', secret).update(body).digest('base64');
  }

  afterEach(() => {
    delete process.env.SHOPIFY_WEBHOOK_SECRET;
  });

  it('verifies a correctly signed webhook', () => {
    process.env.SHOPIFY_WEBHOOK_SECRET = SECRET;
    const service = new ShopifyService();
    const body = Buffer.from(JSON.stringify({ id: 1 }));
    expect(service.verify(body, sign(body))).toBe(true);
  });

  it('rejects a tampered signature', () => {
    process.env.SHOPIFY_WEBHOOK_SECRET = SECRET;
    const service = new ShopifyService();
    const body = Buffer.from(JSON.stringify({ id: 1 }));
    expect(() => service.verify(body, sign(body, 'wrong-secret'))).toThrow(
      UnauthorizedException,
    );
  });

  it('reports unconfigured when no secret is set', () => {
    const service = new ShopifyService();
    expect(service.configured).toBe(false);
    expect(service.verify(Buffer.from('{}'))).toBe(false);
  });

  it('normalizes a Shopify order payload', () => {
    const service = new ShopifyService();
    const normalized = service.normalizeOrder({
      id: 12345,
      email: 'buyer@example.com',
      currency: 'USD',
      total_price: '29.00',
      financial_status: 'paid',
      line_items: [{ sku: 'chain-tee', title: 'ChainCart Tee', quantity: 1, price: '29.00' }],
    });
    expect(normalized.shopifyOrderId).toBe(12345);
    expect(normalized.items).toHaveLength(1);
    expect(normalized.items[0].sku).toBe('chain-tee');
  });
});
