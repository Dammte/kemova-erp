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
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../users/entities/user.entity';
import {
  CreateExpenseDto,
  CreateRecurringExpenseDto,
  UpdateExpenseDto,
  UpdateRecurringExpenseDto,
} from './dto/expense.dto';
import { FinanceService } from './finance.service';

/** Finanzas: the owner's view of costs and profit. Never the partner stores. */
@Controller('finance')
@Roles(UserRole.SUPER_ADMIN)
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  /** ?from=AAAA-MM&to=AAAA-MM; this year so far by default. */
  @Get('summary')
  summary(@Query('from') from?: string, @Query('to') to?: string) {
    return this.finance.summary(from, to);
  }

  /** ?from=AAAA-MM&to=AAAA-MM: the overview of the B2B stores. */
  @Get('b2b')
  b2b(@Query('from') from?: string, @Query('to') to?: string) {
    return this.finance.b2b(from, to);
  }

  @Get('expenses')
  expenses(@Query('month') month?: string) {
    return this.finance.listExpenses(month);
  }

  @Post('expenses')
  createExpense(@Body() dto: CreateExpenseDto) {
    return this.finance.createExpense(dto);
  }

  @Patch('expenses/:id')
  updateExpense(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateExpenseDto,
  ) {
    return this.finance.updateExpense(id, dto);
  }

  @Delete('expenses/:id')
  @HttpCode(204)
  removeExpense(@Param('id', ParseUUIDPipe) id: string) {
    return this.finance.removeExpense(id);
  }

  @Get('recurring')
  recurring() {
    return this.finance.listRecurring();
  }

  @Post('recurring')
  createRecurring(@Body() dto: CreateRecurringExpenseDto) {
    return this.finance.createRecurring(dto);
  }

  @Patch('recurring/:id')
  updateRecurring(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRecurringExpenseDto,
  ) {
    return this.finance.updateRecurring(id, dto);
  }

  @Delete('recurring/:id')
  @HttpCode(204)
  removeRecurring(@Param('id', ParseUUIDPipe) id: string) {
    return this.finance.removeRecurring(id);
  }
}
