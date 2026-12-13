import { OmitType, PartialType } from '@nestjs/mapped-types';
import { asSentence } from '../../common/text-format';
import { Transform, Type } from 'class-transformer';
import { CreateDeviceDto } from '../../devices/dto/create-device.dto';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
  ValidateNested,
  IsISO8601,
  IsInt,
  IsNumber,
  Max,
  Min,
  MinLength,
} from 'class-validator';
import {
  ORDER_TESTS,
  OrderResult,
  OrderTest,
} from '../entities/service-order.entity';
import { ConsumedPartDto } from './consume-parts.dto';
import { CreateServiceOrderDto } from './create-service-order.dto';

/**
 * Design R3 3.4: one line of «Servicios y piezas» as the order page edits it.
 * A catalog service keeps its id; a line written by hand has none.
 */
export class OrderLineEditDto {
  @IsUUID()
  @IsOptional()
  serviceId?: string | null;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1, { message: 'Cada línea necesita un concepto' })
  @MaxLength(150)
  description: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(1_000_000)
  unitPrice: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(99)
  quantity: number;
}

/**
 * Design R3 3.4: the device of the order, edited on its page. Only what
 * changed; `code` or `pattern` replaces the unlock secret and `clearSecret`
 * removes it.
 */
export class EditedDeviceDto extends PartialType(
  OmitType(CreateDeviceDto, [
    'clientId',
    'inventoryCode',
    'status',
    'observations',
  ] as const),
) {
  @IsBoolean()
  @IsOptional()
  clearSecret?: boolean;
}

export class UpdateServiceOrderDto extends PartialType(
  OmitType(CreateServiceOrderDto, [
    'deviceId',
    'inventoryIds',
    'lines',
  ] as const),
) {
  /** null detaches the device from the order. */
  @ValidateIf((_, v) => v !== null)
  @IsUUID()
  @IsOptional()
  deviceId?: string | null;

  /** Only stored when the order is (or becomes) cancelled. */
  @Transform(asSentence)
  @IsString()
  @MaxLength(300)
  @IsOptional()
  cancelReason?: string | null;

  @Transform(asSentence)
  @IsString()
  @MaxLength(1000)
  @IsOptional()
  workDone?: string | null;

  /** Prints the work done on the receipt. */
  @IsBoolean()
  @IsOptional()
  workDoneOnReceipt?: boolean;

  @IsArray()
  @ArrayUnique()
  @IsIn(ORDER_TESTS, { each: true })
  @IsOptional()
  testsDone?: OrderTest[];

  /** Only for a finished or delivered order; null clears it. */
  @ValidateIf((_, v) => v !== null)
  @IsEnum(OrderResult)
  @IsOptional()
  result?: OrderResult | null;

  /** Required when the result is "not repaired". */
  @Transform(asSentence)
  @IsString()
  @MaxLength(300)
  @IsOptional()
  notRepairedReason?: string | null;

  /** "Garantía no procede": only on a warranty claim; null clears it. */
  @Transform(asSentence)
  @IsString()
  @MaxLength(300)
  @IsOptional()
  warrantyRejectedReason?: string | null;

  /**
   * Why the order is handed over with money still owed. Not a column: it only
   * goes to the history when the order becomes delivered with a balance.
   */
  @Transform(asSentence)
  @IsString()
  @MaxLength(300)
  @IsOptional()
  owedReason?: string | null;

  /**
   * Parts used, taken out of stock in the same transaction as the change
   * (usually finishing the order). Not a column.
   */
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ConsumedPartDto)
  @IsOptional()
  parts?: ConsumedPartDto[];

  /**
   * Design R3 B5: the order's updatedAt when the screen loaded it. If someone
   * changed the order since, the edit is refused (409) instead of silently
   * overwriting their change. Not a column.
   */
  @IsISO8601({ strict: true })
  @IsOptional()
  expectedUpdatedAt?: string;

  /**
   * All the lines of the order, in order. The total becomes their sum (no
   * «Ajuste» line); it cannot go below what was already charged. Not sent
   * with serviceIds or totalPrice.
   */
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => OrderLineEditDto)
  @IsOptional()
  editedLines?: OrderLineEditDto[];

  /** The order's device as edited on the order page; see EditedDeviceDto. */
  @ValidateNested()
  @Type(() => EditedDeviceDto)
  @IsOptional()
  editedDevice?: EditedDeviceDto;
}
