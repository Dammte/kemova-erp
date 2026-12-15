import { Type } from 'class-transformer';
import {
  IsNotEmpty,
  IsNumber,
  Max,
  Min,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

export class OpenInvoiceReportDto {
  @IsUUID()
  storeId: string;

  /** A month AAAA-MM, an ISO week AAAA-Www or one order O-código. */
  @Matches(
    /^(\d{4}-((0[1-9]|1[0-2])|W(0[1-9]|[1-4]\d|5[0-3]))|O-[A-Za-z0-9-]{1,30})$/,
    {
      message: 'El periodo debe tener la forma AAAA-MM, AAAA-Www u O-código',
    },
  )
  month: string;
}

/** The reason is optional (Daniel, 2026-12-10). */
export class ExcludeOrderDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

export class MarkReadyDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class RegisterInvoiceDto {
  @IsString()
  @IsNotEmpty({ message: 'Escribe el número de factura de Odoo' })
  @MaxLength(120)
  odooRef: string;
}

/**
 * A correction line: signed, VAT included. Negative cancels something
 * already invoiced; positive bills something that was missed.
 */
export class AdjustmentDto {
  @IsString()
  @IsNotEmpty({ message: 'Explica la corrección' })
  @MaxLength(200)
  description: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false })
  @Min(-100000)
  @Max(100000)
  amount: number;

  /** The order it corrects, if any. */
  @IsOptional()
  @IsUUID()
  orderId?: string;
}
