import {
  Body,
  Controller,
  Get,
  Headers,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { IsString } from 'class-validator';
import { PaymentsService } from './payments.service';

class CheckoutDto {
  @IsString()
  orderId!: string;
}

@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get('status')
  status() {
    return {
      provider: 'stripe',
      mode: this.payments.enabled ? 'test' : 'mock',
      testCard: '4242 4242 4242 4242',
    };
  }

  /** Create a fiat checkout session (Stripe test mode or a mock). */
  @Post('checkout')
  checkout(@Body() dto: CheckoutDto) {
    return this.payments.createCheckoutSession(dto.orderId);
  }

  /**
   * Stripe webhook receiver. Uses the raw body captured in main-body middleware
   * when a webhook secret is configured; otherwise best-effort JSON.
   */
  @Post('webhook')
  webhook(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('stripe-signature') signature?: string,
  ) {
    const raw = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
    return this.payments.handleWebhook(raw, signature);
  }
}
