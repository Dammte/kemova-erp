import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Expense, RecurringExpense } from './entities/expense.entity';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';

@Module({
  imports: [TypeOrmModule.forFeature([Expense, RecurringExpense])],
  controllers: [FinanceController],
  providers: [FinanceService],
})
export class FinanceModule {}
