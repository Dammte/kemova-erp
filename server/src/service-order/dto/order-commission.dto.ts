import { Type } from 'class-transformer';
import { IsEnum, IsNumber, Max, Min, ValidateIf } from 'class-validator';
import { CommissionType } from '../../stores/entities/store.entity';

/**
 * This order's own commission; `type: null` goes back to the store's.
 */
export class OrderCommissionDto {
  @ValidateIf((_, v) => v !== null)
  @IsEnum(CommissionType)
  type: CommissionType | null;

  @ValidateIf((o: OrderCommissionDto) => o.type !== null)
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(99999)
  value?: number;
}
