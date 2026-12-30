import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../users/entities/user.entity';
import { ServiceOrderService } from './service-order.service';
import { CreateServiceOrderDto } from './dto/create-service-order.dto';
import { UpdateServiceOrderDto } from './dto/update-service-order.dto';
import { ConsumePartsDto } from './dto/consume-parts.dto';
import { CreateIntakeDto } from './dto/create-intake.dto';
import { IntakeService } from './intake.service';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { OrderPaymentsService } from './order-payments.service';
import { ListOrdersDto } from './dto/list-orders.dto';
import { BulkStatusDto } from './dto/bulk-status.dto';
import { OrderListService } from './order-list.service';
import { OrderCommissionDto } from './dto/order-commission.dto';
import { OrderLineB2bDto } from './dto/order-line-b2b.dto';
import { OrderInternalUseDto } from './dto/order-internal-use.dto';
import { WorkshopStatusDto } from './dto/workshop-status.dto';
import { ReceivedAtDto } from './dto/received-at.dto';
import { WorkDatesDto } from './dto/work-dates.dto';
import { HandoverDto } from './dto/handover.dto';

@Controller('service-orders')
export class ServiceOrderController {
  constructor(
    private readonly serviceOrderService: ServiceOrderService,
    private readonly intakeService: IntakeService,
    private readonly paymentsService: OrderPaymentsService,
    private readonly orderListService: OrderListService,
  ) {}

  @Post()
  async create(
    @Body() dto: CreateServiceOrderDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.serviceOrderService.create(dto, {
      storeId: await this.serviceOrderService.storeIdFor(user),
      actor: user,
    });
  }

  /** One-screen intake: client + device + order in a single transaction. */
  @Post('intake')
  intake(@Body() dto: CreateIntakeDto, @CurrentUser() user: AuthUser) {
    return this.intakeService.create(dto, user);
  }

  @Get()
  findAll(@CurrentUser() user: AuthUser) {
    return this.serviceOrderService.findAll(user);
  }

  /** Design 1.4: one page of the order list, with the count of each tab. */
  @Get('list')
  list(@Query() query: ListOrdersDto, @CurrentUser() user: AuthUser) {
    return this.orderListService.list(query, user);
  }

  @Get('client/:clientId')
  findByClient(
    @Param('clientId', ParseUUIDPipe) clientId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.serviceOrderService.findByClientId(clientId, user);
  }

  /** Open orders and past deliveries of an IMEI, for the intake warnings. */
  @Get('by-imei')
  lookupImei(@Query('imei') imei = '', @CurrentUser() user: AuthUser) {
    return this.serviceOrderService.lookupImei(imei, user);
  }

  @Get(':id')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.serviceOrderService.findOne(id, user);
  }

  /** Design R3 B4: the same status for the orders picked in the list. */
  @Post('bulk-status')
  @HttpCode(200)
  bulkStatus(@Body() dto: BulkStatusDto, @CurrentUser() user: AuthUser) {
    return this.serviceOrderService.bulkStatus(dto, user);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateServiceOrderDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.serviceOrderService.update(id, dto, user, undefined, true);
  }

  /** When the device came in, to type in orders from earlier days. */
  @Patch(':id/received-at')
  setReceivedAt(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReceivedAtDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.serviceOrderService.setReceivedAt(id, dto.receivedAt, user);
  }

  /** When the order was finished and delivered, to correct what was recorded late. */
  @Patch(':id/work-dates')
  setWorkDates(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: WorkDatesDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.serviceOrderService.setWorkDates(id, dto, user);
  }

  /** A partner store's commission on this order: the store's or its own. */
  @Get(':id/commission')
  @Roles(UserRole.SUPER_ADMIN)
  commission(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.serviceOrderService.commission(id, user);
  }

  /** Gives the order its own commission, or back the store's (owner only). */
  @Patch(':id/commission')
  @Roles(UserRole.SUPER_ADMIN)
  setCommission(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OrderCommissionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.serviceOrderService.setCommission(id, dto, user);
  }

  /**
   * Sets, or takes away, the B2B price of one line of a B2B order (owner
   * only): it is how a line written by hand gets a price Kemova invoices.
   */
  @Patch(':id/lines/:lineId/b2b')
  @Roles(UserRole.SUPER_ADMIN)
  setLineB2b(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('lineId', ParseUUIDPipe) lineId: string,
    @Body() dto: OrderLineB2bDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.serviceOrderService.setLineB2b(id, lineId, dto, user);
  }

  /**
   * Leaves a partner store's order out of the accounts (its invoice, its
   * commission and Finanzas), or counts it again (owner only).
   */
  @Patch(':id/internal-use')
  @Roles(UserRole.SUPER_ADMIN)
  setInternalUse(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OrderInternalUseDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.serviceOrderService.setInternalUse(id, dto.internalUse, user);
  }

  /** The workshop's own status of a partner store's order. */
  @Patch(':id/workshop-status')
  @Roles(UserRole.SUPER_ADMIN)
  setWorkshopStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: WorkshopStatusDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.serviceOrderService.setWorkshopStatus(id, dto.status, user);
  }

  /** A partner store's device received or handed back without a shipment. */
  @Post(':id/handover')
  @Roles(UserRole.SUPER_ADMIN)
  @HttpCode(200)
  handover(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: HandoverDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.serviceOrderService.handover(id, dto.to, user);
  }

  /** Charges and refunds of the order, oldest first. */
  @Get(':id/payments')
  listPayments(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.paymentsService.list(id, user);
  }

  /** Registers a charge or a refund; repeating the same `id` never charges twice. */
  @Post(':id/payments')
  async addPayment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreatePaymentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.paymentsService.record(
      id,
      dto,
      user,
      await this.serviceOrderService.storeIdFor(user),
    );
  }

  /**
   * Atomically takes the given parts out of stock and records them on the
   * order. The stock is the workshop's: only the administrator uses it.
   */
  @Post(':id/consume-parts')
  @Roles(UserRole.SUPER_ADMIN)
  @HttpCode(200)
  consumeParts(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConsumePartsDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.serviceOrderService.consumeParts(id, dto, user);
  }

  @Delete(':id')
  @Roles(UserRole.SUPER_ADMIN)
  @HttpCode(204)
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.serviceOrderService.remove(id, user.id);
  }
}
