import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthUser } from '../auth/auth.types';
import { UserRole } from '../users/entities/user.entity';
import { BackupService } from './backup.service';
import { StoreExportService } from './store-export.service';

/**
 * Design R2 3.13 «Copia de seguridad»: the full copy is the administrator's;
 * a store account only downloads its own orders and clients.
 */
@Controller('backup')
@Roles(UserRole.SUPER_ADMIN)
export class BackupController {
  constructor(
    private readonly backup: BackupService,
    private readonly storeExport: StoreExportService,
  ) {}

  @Get('status')
  status() {
    return this.backup.status();
  }

  /** POST, not GET: exporting is recorded in the audit log. */
  @Post('export')
  @HttpCode(200)
  export(@CurrentUser() actor: AuthUser) {
    return this.backup.export(actor.id);
  }

  /** The store's own orders and clients, for its Excel. Recorded too. */
  @Post('store-export')
  @Roles(UserRole.STORE_ADMIN)
  @HttpCode(200)
  exportStore(@CurrentUser() actor: AuthUser) {
    return this.storeExport.export(actor);
  }
}
