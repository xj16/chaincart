import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import * as express from 'express';
import type { Request } from 'express';
import { AppModule } from './app.module';

/**
 * Parse the CORS allowlist. In development we default to permissive CORS so the
 * storefront on :3000 just works; set `CORS_ORIGINS` (comma-separated) to lock
 * the API down to specific origins in a real deployment.
 */
function corsOrigin(): boolean | string[] {
  const raw = process.env.CORS_ORIGINS?.trim();
  if (!raw) return true; // dev default: reflect request origin
  return raw.split(',').map((o) => o.trim()).filter(Boolean);
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    cors: {
      origin: corsOrigin(),
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'x-api-key', 'authorization', 'stripe-signature', 'x-shopify-hmac-sha256'],
      maxAge: 86400,
    },
  });

  // Preserve the raw request body so Stripe and Shopify webhook signatures can
  // be verified byte-for-byte. Nest still parses JSON for controllers via
  // req.body. A body-size cap keeps a hostile client from exhausting memory.
  const bodyLimit = process.env.BODY_LIMIT ?? '1mb';
  app.use(
    express.json({
      limit: bodyLimit,
      verify: (req: Request & { rawBody?: Buffer }, _res, buf) => {
        req.rawBody = Buffer.from(buf);
      },
    }),
  );

  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  // Flush the persisted order store and close connections on SIGINT/SIGTERM.
  app.enableShutdownHooks();

  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port);

  Logger.log(`ChainCart API listening on http://localhost:${port}/api`, 'Bootstrap');
}

bootstrap();
