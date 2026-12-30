import { Type } from 'class-transformer';
import { IsNumber, Max, Min, ValidateIf } from 'class-validator';

/**
 * The B2B price (before VAT) Kemova invoices for one unit of a line of a B2B
 * order (Daniel, 2026-12-29). null takes it away: the line goes back to the
 * store's fallback commission.
 */
export class OrderLineB2bDto {
  @ValidateIf((_, v) => v !== null)
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(1_000_000)
  b2bUnitPrice: number | null;
}
