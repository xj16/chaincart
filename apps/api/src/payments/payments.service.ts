import { Injectable, Logger } from '@nestjs/common';
import Stripe from 'stripe';
import { OrdersService } from '../orders/orders.service';

export interface CheckoutSessionResult {
  mode: 'stripe-test' | 'mock';
  sessionId: string;
  url: string;
  amountUsdCents: number;
  message: string;
}

/**
 * Stripe TEST-mode fiat fallback for buyers without a wallet.
 *
 * - If `STRIPE_SECRET_KEY` is set to a `sk_test_...` key, we create a real
 *   Stripe Checkout Session in test mode (no real money moves).
 * - If no key is present, we return a deterministic MOCK session so the demo
 *   runs 100% free and offline. This is the default path in CI and locally.
 *
 * A live (`sk_live_...`) key is rejected outright — this project never intends
 * to move real money.
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private readonly stripe: Stripe | null;
  private readonly successUrl =
    process.env.CHECKOUT_SUCCESS_URL ?? 'http://localhost:3000/checkout/success';
  private readonly cancelUrl =
    process.env.CHECKOUT_CANCEL_URL ?? 'http://localhost:3000/checkout/cancel';

  constructor(private readonly orders: OrdersService) {
    const key = process.env.STRIPE_SECRET_KEY?.trim();
    if (!key) {
      this.logger.log('No STRIPE_SECRET_KEY set — using mock fiat checkout.');
      this.stripe = null;
    } else if (key.startsWith('sk_live_')) {
      this.logger.warn(
        'A live Stripe key was provided but ChainCart refuses live keys. Falling back to mock.',
      );
      this.stripe = null;
    } else {
      this.logger.log('Stripe TEST mode enabled.');
      // Pin to the SDK's bundled API version to stay compatible across upgrades.
      this.stripe = new Stripe(key);
    }
  }

  get enabled(): boolean {
    return this.stripe !== null;
  }

  async createCheckoutSession(orderId: string): Promise<CheckoutSessionResult> {
    const order = this.orders.findOne(orderId);

    if (!this.stripe) {
      const sessionId = `mock_sess_${orderId.slice(0, 8)}`;
      this.orders.markPaidFiat(orderId, sessionId);
      return {
        mode: 'mock',
        sessionId,
        url: `${this.successUrl}?session_id=${sessionId}&mock=1`,
        amountUsdCents: order.totalUsdCents,
        message:
          'Mock checkout: no Stripe key configured, so the order was marked paid instantly for demo purposes.',
      };
    }

    const session = await this.stripe.checkout.sessions.create({
      mode: 'payment',
      success_url: `${this.successUrl}?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: this.cancelUrl,
      client_reference_id: orderId,
      line_items: order.lines.map((line) => ({
        quantity: line.quantity,
        price_data: {
          currency: 'usd',
          unit_amount: line.priceUsdCents,
          product_data: { name: line.title },
        },
      })),
      metadata: { chaincartOrderId: orderId },
    });

    return {
      mode: 'stripe-test',
      sessionId: session.id,
      url: session.url ?? this.cancelUrl,
      amountUsdCents: order.totalUsdCents,
      message: 'Stripe TEST checkout session created. Use test card 4242 4242 4242 4242.',
    };
  }

  /**
   * Handle Stripe webhook events. In mock mode there is nothing to verify; with
   * a real test key and `STRIPE_WEBHOOK_SECRET`, the signature is validated.
   */
  handleWebhook(rawBody: Buffer, signature?: string): { received: boolean; type?: string } {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!this.stripe || !secret || !signature) {
      // Best-effort parse for the demo; never trust this in production.
      try {
        const event = JSON.parse(rawBody.toString('utf8'));
        this.applyEvent(event);
        return { received: true, type: event?.type };
      } catch {
        return { received: true };
      }
    }

    const event = this.stripe.webhooks.constructEvent(rawBody, signature, secret);
    this.applyEvent(event);
    return { received: true, type: event.type };
  }

  private applyEvent(event: any) {
    if (event?.type === 'checkout.session.completed') {
      const orderId =
        event.data?.object?.client_reference_id ??
        event.data?.object?.metadata?.chaincartOrderId;
      if (orderId) {
        try {
          this.orders.markPaidFiat(orderId, event.data.object.id);
          this.logger.log(`Order ${orderId} marked paid via Stripe test webhook.`);
        } catch (err) {
          this.logger.warn(`Webhook referenced unknown order ${orderId}: ${err}`);
        }
      }
    }
  }
}
