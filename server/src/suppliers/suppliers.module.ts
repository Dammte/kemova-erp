import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SupplierCostsController } from './costs/supplier-costs.controller';
import { SupplierCostsService } from './costs/supplier-costs.service';
import { Supplier } from './entities/supplier.entity';
import {
  SupplierOrder,
  SupplierOrderLine,
} from './entities/supplier-order.entity';
import { SupplierOrdersController } from './orders/supplier-orders.controller';
import { SupplierOrdersService } from './orders/supplier-orders.service';
import { SuppliersController } from './suppliers.controller';
import { SuppliersService } from './suppliers.service';
import { SupplierWebService } from './web/supplier-web.service';

/** The companies Kemova buys parts from, and the orders read from their websites. */
@Module({
  imports: [
    TypeOrmModule.forFeature([Supplier, SupplierOrder, SupplierOrderLine]),
  ],
  controllers: [
    SuppliersController,
    SupplierOrdersController,
    SupplierCostsController,
  ],
  providers: [
    SuppliersService,
    SupplierWebService,
    SupplierOrdersService,
    SupplierCostsService,
  ],
  exports: [SuppliersService, SupplierWebService, SupplierOrdersService],
})
export class SuppliersModule {}
