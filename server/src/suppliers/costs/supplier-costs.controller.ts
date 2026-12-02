import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { AuthUser } from '../../auth/auth.types';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { UserRole } from '../../users/entities/user.entity';
import { SupplierCostsService } from './supplier-costs.service';

/** «Actualizar costes» in Inventario: the administrator's, like the suppliers. */
@Roles(UserRole.SUPER_ADMIN)
@Controller('supplier-costs')
export class SupplierCostsController {
  constructor(private readonly costs: SupplierCostsService) {}

  @Get()
  status() {
    return this.costs.status();
  }

  /** Starts reading the suppliers' prices; GET tells how it goes. */
  @Post()
  @HttpCode(202)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  start(@CurrentUser() user: AuthUser) {
    return this.costs.start('manual', user.id);
  }
}
