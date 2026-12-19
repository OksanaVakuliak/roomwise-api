import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { SentryModule } from '@sentry/nestjs/setup';
import { LoggerModule } from 'nestjs-pino';
import { ZodSerializerInterceptor, ZodValidationPipe } from 'nestjs-zod';
import { ClockModule } from './common/clock/clock.module';
import { HttpExceptionFilter } from './common/http/http-exception.filter';
import { MaintenanceModule } from './common/maintenance/maintenance.module';
import { PrismaModule } from './common/prisma/prisma.module';
import { ClientIpThrottlerGuard } from './common/throttling/client-ip-throttler.guard';
import { DemoWriteThrottlerGuard } from './common/throttling/demo-write-throttler.guard';
import { PublicWriteThrottlerGuard } from './common/throttling/public-write-throttler.guard';
import { validateEnv } from './config/env';
import { pinoHttpOptions } from './config/logger';
import { AdminAuthGuard } from './modules/auth/admin-auth.guard';
import { AuthModule } from './modules/auth/auth.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { CutsModule } from './modules/cuts/cuts.module';
import { ElementsModule } from './modules/elements/elements.module';
import { HealthModule } from './modules/health/health.module';
import { PricingModule } from './modules/pricing/pricing.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { SandboxModule } from './modules/sandbox/sandbox.module';

const RATE_LIMIT_TTL_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 100;

@Module({
  imports: [
    ConfigModule.forRoot({
      cache: true,
      isGlobal: true,
      validate: validateEnv,
    }),
    LoggerModule.forRoot({
      pinoHttp: pinoHttpOptions,
    }),
    PrismaModule,
    ClockModule,
    SentryModule.forRoot(),
    ThrottlerModule.forRoot([
      { ttl: RATE_LIMIT_TTL_MS, limit: RATE_LIMIT_MAX_REQUESTS },
    ]),
    HealthModule,
    MaintenanceModule,
    AuthModule,
    CatalogModule,
    CutsModule,
    ElementsModule,
    PricingModule,
    ProjectsModule,
    SandboxModule,
  ],
  providers: [
    {
      provide: APP_PIPE,
      useClass: ZodValidationPipe,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: ZodSerializerInterceptor,
    },
    {
      provide: APP_FILTER,
      useClass: HttpExceptionFilter,
    },
    {
      provide: APP_GUARD,
      useClass: ClientIpThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: AdminAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: DemoWriteThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: PublicWriteThrottlerGuard,
    },
  ],
})
export class AppModule {}
