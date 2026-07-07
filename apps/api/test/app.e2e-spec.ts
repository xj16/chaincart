import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as express from 'express';
import type { Request } from 'express';
import { createHmac } from 'crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';

/**
 * End-to-end API suite. Boots the real Nest application (all modules, the global
 * ValidationPipe, the raw-body webhook middleware) and drives it through
 * supertest, covering the paths the unit specs cannot: the validation pipe's
 * whitelist behavior, the Stripe mock checkout + webhook flow, Shopify HMAC
 * verification (401 on a bad signature, verified on a good one), and the
 * escrow endpoints degrading gracefully with no devnet running.
 */
describe('ChainCart API (e2e)', () => {
  let app: INestApplication;
  const SHOPIFY_SECRET = 'test_shopify_secret';

  beforeAll(async () => {
    // Configure the Shopify HMAC secret before the module is instantiated.
    process.env.SHOPIFY_WEBHOOK_SECRET = SHOPIFY_SECRET;
    // Ensure no Stripe key so the mock path is exercised deterministically.
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();

    // Mirror main.ts: raw-body middleware + global validation pipe + prefix.
    app.use(
      express.json({
        verify: (req: Request & { rawBody?: Buffer }, _res, buf) => {
          req.rawBody = Buffer.from(buf);
        },
      }),
    );
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
    );

    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  const http = () => request(app.getHttpServer());

  describe('catalog + health', () => {
    it('GET /api/health is live', async () => {
      const res = await http().get('/api/health').expect(200);
      expect(res.body.status).toBeDefined();
    });

    it('GET /api/products returns the catalog with seller addresses', async () => {
      const res = await http().get('/api/products').expect(200);
      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.length).toBeGreaterThan(0);
      expect(res.body[0].sellerAddress).toMatch(/^0x[0-9a-fA-F]{40}$/);
    });
  });

  describe('orders + ValidationPipe', () => {
    it('creates an order from valid items', async () => {
      const res = await http()
        .post('/api/orders')
        .send({ items: [{ productId: 'chain-tee', quantity: 2 }] })
        .expect(201);
      expect(res.body.id).toBeDefined();
      expect(res.body.status).toBe('pending');
      expect(res.body.totalEth).toBe('0.02');
      // The seller should be resolved from the product record, not hardcoded.
      expect(res.body.seller).toMatch(/^0x[0-9a-fA-F]{40}$/);
    });

    it('rejects unknown/extra fields (forbidNonWhitelisted)', async () => {
      await http()
        .post('/api/orders')
        .send({ items: [{ productId: 'chain-tee', quantity: 1 }], evil: 'yes' })
        .expect(400);
    });

    it('rejects a malformed quantity (validation)', async () => {
      await http()
        .post('/api/orders')
        .send({ items: [{ productId: 'chain-tee', quantity: -3 }] })
        .expect(400);
    });

    it('rejects a non-Ethereum buyer address', async () => {
      await http()
        .post('/api/orders')
        .send({ items: [{ productId: 'chain-tee', quantity: 1 }], buyer: 'not-an-address' })
        .expect(400);
    });

    it('filters orders by buyer', async () => {
      const buyer = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
      await http()
        .post('/api/orders')
        .send({ items: [{ productId: 'node-mug', quantity: 1 }], buyer })
        .expect(201);
      const res = await http().get(`/api/orders?buyer=${buyer}`).expect(200);
      expect(res.body.length).toBeGreaterThan(0);
      expect(res.body.every((o: any) => o.buyer?.toLowerCase() === buyer.toLowerCase())).toBe(true);
    });
  });

  describe('Stripe mock payment path', () => {
    it('reports mock mode when no key is set', async () => {
      const res = await http().get('/api/payments/status').expect(200);
      expect(res.body.mode).toBe('mock');
    });

    it('marks an order paid_fiat via the mock checkout', async () => {
      const order = await http()
        .post('/api/orders')
        .send({ items: [{ productId: 'gas-candle', quantity: 1 }] })
        .expect(201);

      const checkout = await http()
        .post('/api/payments/checkout')
        .send({ orderId: order.body.id })
        .expect(201);
      expect(checkout.body.mode).toBe('mock');

      const after = await http().get(`/api/orders/${order.body.id}`).expect(200);
      expect(after.body.status).toBe('paid_fiat');
    });

    it('flips status via a checkout.session.completed webhook', async () => {
      const order = await http()
        .post('/api/orders')
        .send({ items: [{ productId: 'ledger-notebook', quantity: 1 }] })
        .expect(201);

      await http()
        .post('/api/payments/webhook')
        .send({
          type: 'checkout.session.completed',
          data: { object: { id: 'evt_sess_1', client_reference_id: order.body.id } },
        })
        .expect(201);

      const after = await http().get(`/api/orders/${order.body.id}`).expect(200);
      expect(after.body.status).toBe('paid_fiat');
      expect(after.body.stripeSessionId).toBe('evt_sess_1');
    });
  });

  describe('Shopify HMAC verification', () => {
    const payload = JSON.stringify({
      id: 12345,
      email: 'buyer@example.com',
      currency: 'USD',
      total_price: '42.00',
      financial_status: 'paid',
      line_items: [{ sku: 'SKU-1', title: 'Thing', quantity: 2, price: '21.00' }],
    });

    it('returns 401 on a bad signature', async () => {
      await http()
        .post('/api/shopify/webhooks/orders-create')
        .set('Content-Type', 'application/json')
        .set('X-Shopify-Hmac-Sha256', 'totally-wrong')
        .send(payload)
        .expect(401);
    });

    it('returns verified:true and normalizes on a good signature', async () => {
      const digest = createHmac('sha256', SHOPIFY_SECRET).update(payload).digest('base64');
      const res = await http()
        .post('/api/shopify/webhooks/orders-create')
        .set('Content-Type', 'application/json')
        .set('X-Shopify-Hmac-Sha256', digest)
        .send(payload)
        .expect(201);
      expect(res.body.verified).toBe(true);
      expect(res.body.order.shopifyOrderId).toBe(12345);
      expect(res.body.order.items).toHaveLength(1);
    });
  });

  describe('escrow endpoints degrade gracefully without a devnet', () => {
    it('GET /api/escrow/status reports connected:false', async () => {
      const res = await http().get('/api/escrow/status').expect(200);
      // No RPC/deployment in CI -> connected must be false, never a 500.
      expect(res.body.connected).toBe(false);
      expect(typeof res.body.reason).toBe('string');
    });
  });
});
