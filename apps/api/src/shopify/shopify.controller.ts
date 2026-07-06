import { Controller, Get, Headers, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { ShopifyService } from './shopify.service';

@Controller('shopify')
export class ShopifyController {
  constructor(private readonly shopify: ShopifyService) {}

  @Get('status')
  status() {
    return {
      integration: 'shopify-dev-store',
      hmacConfigured: this.shopify.configured,
      note: 'Point a free Shopify dev store webhook at POST /api/shopify/webhooks/orders-create',
    };
  }

  /**
   * Receives Shopify `orders/create` webhooks. Verifies the HMAC signature and
   * returns the normalized order. Uses the raw body preserved by the JSON
   * middleware in main.ts so the signature check runs against exact bytes.
   */
  @Post('webhooks/orders-create')
  ordersCreate(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('x-shopify-hmac-sha256') hmac?: string,
  ) {
    const raw = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
    const verified = this.shopify.verify(raw, hmac);
    const order = this.shopify.normalizeOrder(req.body);
    return { received: true, verified, order };
  }
}
