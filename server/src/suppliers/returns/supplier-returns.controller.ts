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
import type { AuthUser } from '../../auth/auth.types';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { UserRole } from '../../users/entities/user.entity';
import {
  AddSupplierReturnLineDto,
  CreateSupplierReturnDto,
  CreditSupplierReturnDto,
  ListSupplierReturnsDto,
  SendSupplierReturnDto,
  SupplierReturnLineDto,
  UpdateSupplierReturnDto,
} from '../dto/supplier-return.dto';
import { SupplierReturnsService } from './supplier-returns.service';

/** Proveedores › Devoluciones: the administrator's, like the rest of Proveedores. */
@Roles(UserRole.SUPER_ADMIN)
@Controller('supplier-returns')
export class SupplierReturnsController {
  constructor(private readonly returns: SupplierReturnsService) {}

  @Get()
  list(@Query() dto: ListSupplierReturnsDto) {
    return this.returns.list(dto);
  }

  @Post()
  create(@Body() dto: CreateSupplierReturnDto, @CurrentUser() user: AuthUser) {
    return this.returns.create(dto.supplierId, dto.note, user.id);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.returns.findOne(id);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSupplierReturnDto,
  ) {
    return this.returns.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.returns.removeDraft(id);
  }

  @Post(':id/lines')
  addLine(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddSupplierReturnLineDto,
  ) {
    return this.returns.addLine(id, dto);
  }

  @Patch(':id/lines/:lineId')
  updateLine(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('lineId', ParseUUIDPipe) lineId: string,
    @Body() dto: SupplierReturnLineDto,
  ) {
    return this.returns.updateLine(id, lineId, dto);
  }

  @Delete(':id/lines/:lineId')
  removeLine(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('lineId', ParseUUIDPipe) lineId: string,
  ) {
    return this.returns.removeLine(id, lineId);
  }

  /** «Cerrar y enviar»: the parts leave the stock. */
  @Post(':id/send')
  @HttpCode(200)
  send(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SendSupplierReturnDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.returns.send(id, dto.trackingRef, user.id);
  }

  @Post(':id/reopen')
  @HttpCode(200)
  reopen(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.returns.reopen(id, user.id);
  }

  @Post(':id/credit')
  @HttpCode(200)
  credit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreditSupplierReturnDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.returns.credit(id, dto, user.id);
  }
}
