import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  RETURN_REASONS,
  SUPPLIER_RETURN_STATUSES,
  type ReturnReason,
  type SupplierReturnStatus,
} from '../entities/supplier-return.entity';

/** Trimmed; blank is null. */
const text = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;

export class ListSupplierReturnsDto {
  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @IsOptional()
  @IsIn(SUPPLIER_RETURN_STATUSES)
  status?: SupplierReturnStatus;
}

/** «Nueva devolución»: the supplier's draft, the one already open if there is one. */
export class CreateSupplierReturnDto {
  @IsUUID()
  supplierId: string;

  @Transform(text)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(300)
  @IsOptional()
  note?: string | null;
}

export class UpdateSupplierReturnDto {
  @Transform(text)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(300)
  @IsOptional()
  note?: string | null;

  @Transform(text)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(60)
  @IsOptional()
  trackingRef?: string | null;
}

export class SupplierReturnLineDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(999)
  @IsOptional()
  quantity?: number;

  @IsIn(RETURN_REASONS)
  @IsOptional()
  reason?: ReturnReason;

  /** Euros before VAT; the part's cost when left out. */
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100_000)
  @IsOptional()
  unitCost?: number;

  @IsBoolean()
  @IsOptional()
  fromStock?: boolean;

  @Transform(text)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(40)
  @IsOptional()
  orderRef?: string | null;

  @Transform(text)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(200)
  @IsOptional()
  note?: string | null;
}

export class AddSupplierReturnLineDto extends SupplierReturnLineDto {
  @IsUUID()
  inventoryId: string;
}

export class SendSupplierReturnDto {
  @Transform(text)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(60)
  @IsOptional()
  trackingRef?: string | null;
}

/** The supplier's credit note; amount null takes it back off. */
export class CreditSupplierReturnDto {
  @ValidateIf((_, v) => v !== null)
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(1_000_000)
  amount: number | null;

  @Transform(text)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(60)
  @IsOptional()
  ref?: string | null;

  @ValidateIf((_, v) => v !== null)
  @IsISO8601({ strict: true })
  @IsOptional()
  date?: string | null;
}
