import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthUser } from '../auth/auth.types';
import { UserRole } from '../users/entities/user.entity';
import {
  AdjustmentDto,
  ExcludeOrderDto,
  MarkReadyDto,
  OpenInvoiceReportDto,
  RegisterInvoiceDto,
} from './dto/invoice-report.dto';
import { InvoiceReportsService } from './invoice-reports.service';

/** Facturación: the partner stores' months, reviewed before Odoo. Owner only. */
@Controller('invoice-reports')
@Roles(UserRole.SUPER_ADMIN)
export class InvoiceReportsController {
  constructor(private readonly reports: InvoiceReportsService) {}

  /**
   * Every partner store's report for ?month=AAAA-MM or ?month=AAAA-Www;
   * without it, the current period of ?kind=month|week (this month).
   */
  @Get()
  month(
    @Query('month') month: string | undefined,
    @Query('kind') kind: string | undefined,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.reports.month(month, actor, kind === 'week' ? 'week' : 'month');
  }

  /** Finished orders no report includes yet: the ones to invoice one by one. */
  @Get('pending-orders')
  pendingOrders() {
    return this.reports.pendingOrders();
  }

  /** Every report opened so far, newest first. */
  @Get('history')
  history() {
    return this.reports.history();
  }

  @Post()
  open(@Body() dto: OpenInvoiceReportDto, @CurrentUser() actor: AuthUser) {
    return this.reports.open(dto.storeId, dto.month, actor);
  }

  @Put(':id/exclusions/:orderId')
  exclude(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: ExcludeOrderDto,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.reports.exclude(id, orderId, dto.reason, actor);
  }

  @Delete(':id/exclusions/:orderId')
  include(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.reports.include(id, orderId, actor);
  }

  /** A correction line (signed) on a report in review. */
  @Post(':id/adjustments')
  addAdjustment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdjustmentDto,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.reports.addAdjustment(id, dto, actor);
  }

  @Delete(':id/adjustments/:adjustmentId')
  removeAdjustment(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('adjustmentId', ParseUUIDPipe) adjustmentId: string,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.reports.removeAdjustment(id, adjustmentId, actor);
  }

  @Post(':id/ready')
  ready(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MarkReadyDto,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.reports.markReady(id, dto.note, actor);
  }

  @Post(':id/review')
  reopen(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.reports.reopen(id, actor);
  }

  /** Throws away a report that is not in Odoo yet; its orders become pending. */
  @Delete(':id')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.reports.cancel(id, actor);
  }

  @Post(':id/registered')
  register(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RegisterInvoiceDto,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.reports.register(id, dto.odooRef, actor);
  }
}
