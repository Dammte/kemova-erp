import { INestApplication, ValidationPipe } from '@nestjs/common';
import { SESSION_ENDS_HEADER } from '../auth/auth.constants';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser = require('cookie-parser');
import helmet from 'helmet';
import { AllExceptionsFilter } from './filters/all-exceptions.filter';
import { allowedOrigins } from './security/origin-check.middleware';
import { OwnerOnlyFieldsInterceptor } from './security/owner-only-fields.interceptor';

/**
 * Everything that must be identical in production and in the e2e tests.
 */
export function setupApp(app: INestApplication) {
  const express = app as NestExpressApplication;

  // Render (and the Vercel rewrite in front of it) are proxies: trust the
  // configured number of hops so req.ip is the real client for rate limiting.
  express.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS ?? 1));
  express.disable('x-powered-by');

  app.use(helmet());
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.enableCors({
    origin: allowedOrigins(),
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    credentials: true,
    exposedHeaders: [SESSION_ENDS_HEADER],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      // Unknown fields are dropped, so a request can never set id, createdAt,
      // paymentStatus, performedBy... that the DTO does not declare.
      whitelist: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  // Costs and margins never reach a partner store, whatever the endpoint.
  app.useGlobalInterceptors(new OwnerOnlyFieldsInterceptor());
}
