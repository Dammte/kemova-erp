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
import {
  SupplierReturn,
  SupplierReturnLine,
} from './entities/supplier-return.entity';
import { SupplierReturnsController } from './returns/supplier-returns.controller';
import { SupplierReturnsService } from './returns/supplier-returns.service';
import { SuppliersController } from './suppliers.controller';
import { SuppliersService } from './suppliers.service';
import { SupplierWebService } from './web/supplier-web.service';

/** The companies Kemova buys parts from, and the orders read from their websites. */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Supplier,
      SupplierOrder,
      SupplierOrderLine,
      SupplierReturn,
      SupplierReturnLine,
    ]),
  ],
  controllers: [
    SuppliersController,
    SupplierOrdersController,
    SupplierCostsController,
    SupplierReturnsController,
  ],
  providers: [
    SuppliersService,
    SupplierWebService,
    SupplierOrdersService,
    SupplierCostsService,
    SupplierReturnsService,
  ],
  exports: [SuppliersService, SupplierWebService, SupplierOrdersService],
})
export class SuppliersModule {}
