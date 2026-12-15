import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { BrandsModule } from './brands/brands.module';
import { ClientsModule } from './clients/clients.module';
import { OriginCheckMiddleware } from './common/security/origin-check.middleware';
import { buildDatabaseOptions } from './config/database.config';
import { DevicesModule } from './devices/devices.module';
import { EmailModule } from './email/email.module';
import { InventoryModule } from './inventory/inventory.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PartOrdersModule } from './part-orders/part-orders.module';
import { ModelsModule } from './models/models.module';
import { ServiceHistoryModule } from './service-history/service-history.module';
import { ServiceOrderModule } from './service-order/service-order.module';
import { MessageTemplatesModule } from './message-templates/message-templates.module';
import { QuotesModule } from './quotes/quotes.module';
import { CashModule } from './cash/cash.module';
import { FinanceModule } from './finance/finance.module';
import { TodayModule } from './today/today.module';
import { SearchModule } from './search/search.module';
import { ServicesModule } from './services/services.module';
import { ShipmentsModule } from './shipments/shipments.module';
import { StickyNotesModule } from './sticky-notes/sticky-notes.module';
import { StoresModule } from './stores/stores.module';
import { SuppliersModule } from './suppliers/suppliers.module';
import { TrashModule } from './trash/trash.module';
import { TrackingModule } from './tracking/tracking.module';
import { BackupModule } from './backup/backup.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({ useFactory: () => buildDatabaseOptions() }),
    // Default: 300 requests per minute per IP. Sensitive routes set their own limits.
    ThrottlerModule.forRoot({
      throttlers: [
        {
          name: 'default',
          ttl: 60_000,
          limit: Number(process.env.RATE_LIMIT_PER_MINUTE ?? 300),
        },
      ],
      // Only for automated tests that log in many times from one address.
      skipIf: () =>
        process.env.THROTTLE_DISABLED === 'true' &&
        process.env.NODE_ENV !== 'production',
    }),
    AuditModule,
    EmailModule,
    AuthModule,
    UsersModule,
    StoresModule,
    ClientsModule,
    DevicesModule,
    ServiceHistoryModule,
    ServiceOrderModule,
    InventoryModule,
    PartOrdersModule,
    NotificationsModule,
    SuppliersModule,
    ServicesModule,
    BrandsModule,
    ModelsModule,
    StickyNotesModule,
    ShipmentsModule,
    SearchModule,
    QuotesModule,
    MessageTemplatesModule,
    TodayModule,
    CashModule,
    FinanceModule,
    TrashModule,
    TrackingModule,
    BackupModule,
  ],
  controllers: [AppController],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(OriginCheckMiddleware).forRoutes('*');
  }
}
