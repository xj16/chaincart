import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';

/**
 * Optional API-key guard.
 *
 * A hook for gating write endpoints behind a shared key. It is a no-op unless
 * `API_KEY` is set in the environment — the demo runs open by default so the
 * storefront works with zero configuration, but a deployment can lock down
 * mutating routes by setting `API_KEY` and sending it as `x-api-key` (or a
 * `Bearer` token).
 *
 * Webhook routes (Stripe / Shopify) are intentionally NOT guarded by this — they
 * authenticate with their own HMAC signatures.
 */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  private readonly logger = new Logger(ApiKeyGuard.name);
  private readonly key = process.env.API_KEY?.trim();

  canActivate(context: ExecutionContext): boolean {
    if (!this.key) return true; // open by default (demo mode)

    const req = context.switchToHttp().getRequest<Request>();
    const provided = this.extract(req);
    if (!provided || !this.safeEqual(provided, this.key)) {
      throw new UnauthorizedException('Invalid or missing API key.');
    }
    return true;
  }

  private extract(req: Request): string | undefined {
    const header = req.headers['x-api-key'];
    if (typeof header === 'string' && header.length) return header;
    const auth = req.headers['authorization'];
    if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
      return auth.slice('Bearer '.length);
    }
    return undefined;
  }

  /** Constant-time comparison to avoid leaking the key via timing. */
  private safeEqual(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    let mismatch = 0;
    for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return mismatch === 0;
  }
}
