import { PartialType } from '@nestjs/mapped-types';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  EXPENSE_CATEGORIES,
  ExpenseCategory,
} from '../entities/expense.entity';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

class ExpenseFields {
  @IsString()
  @IsNotEmpty({ message: 'Escribe el concepto' })
  @MaxLength(80)
  concept: string;

  @IsIn(EXPENSE_CATEGORIES, { message: 'Categoría no válida' })
  category: ExpenseCategory;

  /** Before VAT. */
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Importe no válido' })
  @Min(0.01, { message: 'El importe debe ser mayor que 0' })
  @Max(100000)
  amount: number;

  @IsOptional()
  @IsIn([0, 4, 10, 21], { message: 'IVA no válido' })
  vatPct?: number;

  /** IRPF withholding on the amount before VAT (0 = none). */
  @IsOptional()
  @IsIn([0, 7, 15, 19, 21], { message: 'Retención no válida' })
  irpfPct?: number;
}

export class CreateRecurringExpenseDto extends ExpenseFields {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(28)
  dayOfMonth?: number;

  @Matches(MONTH, { message: 'El mes debe tener la forma AAAA-MM' })
  startMonth: string;

  @IsOptional()
  @Matches(MONTH, { message: 'El mes debe tener la forma AAAA-MM' })
  endMonth?: string | null;
}

export class UpdateRecurringExpenseDto extends PartialType(
  CreateRecurringExpenseDto,
) {}

export class CreateExpenseDto extends ExpenseFields {
  @Matches(DAY, { message: 'La fecha debe tener la forma AAAA-MM-DD' })
  date: string;

  @IsOptional()
  @IsIn(['pending', 'paid'])
  status?: 'pending' | 'paid';

  @IsOptional()
  @Matches(DAY, { message: 'La fecha debe tener la forma AAAA-MM-DD' })
  paidOn?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string | null;
}

export class UpdateExpenseDto extends PartialType(CreateExpenseDto) {}
