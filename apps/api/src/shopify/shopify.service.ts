import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Minimal Shopify dev-store integration.
 *
 * Shopify's free development stores can POST order/product webhooks to this
 * endpoint. Each webhook is signed with an HMAC-SHA256 of the raw body using
 * the app's shared secret (`SHOPIFY_WEBHOOK_SECRET`). We verify that signature
 * exactly the way Shopify documents it.
 *
 * When no secret is configured we still accept the payload (demo mode) but flag
 * `verified: false` so it is obvious the signature was not checked.
 */
@Injectable()
export class ShopifyService {
  private readonly logger = new Logger(ShopifyService.name);
  private readonly secret = process.env.SHOPIFY_WEBHOOK_SECRET?.trim();

  get configured(): boolean {
    return Boolean(this.secret);
  }

  /**
   * Verify the `X-Shopify-Hmac-Sha256` header against the raw request body.
   * Returns true when valid; throws Unauthorized when a secret is set but the
   * signature does not match.
   */
  verify(rawBody: Buffer, hmacHeader?: string): boolean {
    if (!this.secret) {
      this.logger.warn('SHOPIFY_WEBHOOK_SECRET not set — skipping HMAC verification.');
      return false;
    }
    if (!hmacHeader) {
      throw new UnauthorizedException('Missing X-Shopify-Hmac-Sha256 header.');
    }

    const digest = createHmac('sha256', this.secret).update(rawBody).digest('base64');
    const a = Buffer.from(digest);
    const b = Buffer.from(hmacHeader);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new UnauthorizedException('Shopify HMAC signature mismatch.');
    }
    return true;
  }

  /**
   * Translate a Shopify order webhook payload into the shape ChainCart cares
   * about. Kept pure/stateless so it is trivial to unit test.
   */
  normalizeOrder(payload: any) {
    const lineItems = Array.isArray(payload?.line_items) ? payload.line_items : [];
    return {
      shopifyOrderId: payload?.id ?? null,
      email: payload?.email ?? null,
      currency: payload?.currency ?? 'USD',
      totalPrice: payload?.total_price ?? '0.00',
      financialStatus: payload?.financial_status ?? 'pending',
      items: lineItems.map((li: any) => ({
        sku: li?.sku ?? null,
        title: li?.title ?? 'Unknown',
        quantity: Number(li?.quantity ?? 0),
        price: li?.price ?? '0.00',
      })),
    };
  }
}
