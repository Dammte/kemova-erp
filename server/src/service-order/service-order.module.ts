import { Module } from '@nestjs/common';
import { ServiceOrderService } from './service-order.service';
import { IntakeService } from './intake.service';
import { ClientsModule } from '../clients/clients.module';
import { DevicesModule } from '../devices/devices.module';
import { OrderListService } from './order-list.service';
import { ServiceOrderController } from './service-order.controller';
import { ServiceOrder } from './entities/service-order.entity';
import { OrderLine } from './entities/order-line.entity';
import { OrderPayment } from './entities/order-payment.entity';
import { OrderPaymentsService } from './order-payments.service';
import { Client } from '../clients/entities/client.entity';
import { Device } from '../devices/entities/device.entity';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Service } from '../services/entities/service.entity';
import { Brand } from '../brands/entities/brand.entity';
import { Inventory } from '../inventory/entities/inventory.entity';
import { NotificationsModule } from '../notifications/notifications.module';
import { ServiceHistory } from '../service-history/entities/service-history.entity';

@Module({
  controllers: [ServiceOrderController],
  providers: [
    ServiceOrderService,
    IntakeService,
    OrderPaymentsService,
    OrderListService,
  ],
  exports: [ServiceOrderService],
  imports: [
    ClientsModule,
    DevicesModule,
    NotificationsModule,
    TypeOrmModule.forFeature([
      ServiceOrder,
      OrderLine,
      OrderPayment,
      Client,
      Device,
      Service,
      Brand,
      Inventory,
      ServiceHistory,
    ]),
  ],
})
export class ServiceOrderModule {}
