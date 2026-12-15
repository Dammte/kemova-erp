import { Transform, Type } from 'class-transformer';
import { asSentence, sentenceCase } from '../../common/text-format';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  ORDER_FAULTS,
  OrderFault,
  PaymentMethod,
  Priority,
  ServiceStatus,
} from '../entities/service-order.entity';

const MAX_AMOUNT = 1_000_000;
const lower = ({ value }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;
const blankToUndefined = ({ value }) =>
  value === '' || value === null ? undefined : value;

/** A line typed at intake: what will be done and what it costs. */
export class OrderLineInputDto {
  /**
   * The rate it came from, when it was added with a tap on one. Only used to
   * warn the owner when its part is out of stock; the line stays free text.
   */
  @IsOptional()
  @IsUUID()
  serviceId?: string;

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
  @Max(MAX_AMOUNT)
  unitPrice: number;
}

/**
 * `paymentStatus` and `balance` are not accepted: the server derives them from
 * `totalPrice` and `amountPaid`, so a request cannot mark an unpaid order as paid.
 */
export class CreateServiceOrderDto {
  @IsUUID()
  clientId: string;

  @IsUUID()
  @IsOptional()
  deviceId?: string;

  @Transform(lower)
  @IsEnum(Priority)
  @IsOptional()
  priority?: Priority;

  @IsString()
  @MaxLength(100)
  @IsOptional()
  assignedTo?: string;

  @Transform(lower)
  @IsEnum(ServiceStatus)
  @IsOptional()
  status?: ServiceStatus;

  /** When the client is expected; only with «Pendiente cliente» at intake. */
  @ValidateIf((_, v) => v !== null)
  @IsISO8601({ strict: true })
  @IsOptional()
  appointmentAt?: string | null;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() || null : value,
  )
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(200)
  @IsOptional()
  appointmentNote?: string | null;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(MAX_AMOUNT)
  @IsOptional()
  totalPrice?: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(MAX_AMOUNT)
  @IsOptional()
  amountPaid?: number;

  @Transform(({ value }) => blankToUndefined({ value: lower({ value }) }))
  @IsEnum(PaymentMethod)
  @IsOptional()
  paymentMethod?: PaymentMethod;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? sentenceCase(value) : value,
  )
  @IsString()
  @MaxLength(5000)
  @IsOptional()
  observations?: string;

  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  @IsOptional()
  serviceIds?: string[];

  /**
   * Lines written by hand (concept and amount). The order total is their sum;
   * they are not linked to the price list. Not combinable with serviceIds.
   */
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => OrderLineInputDto)
  @IsOptional()
  lines?: OrderLineInputDto[];

  @IsArray()
  @ArrayUnique()
  @IsIn(ORDER_FAULTS, { each: true })
  @IsOptional()
  reportedFaults?: OrderFault[];

  @Transform(asSentence)
  @IsString()
  @MaxLength(500)
  @IsOptional()
  faultNotes?: string | null;

  @Transform(asSentence)
  @IsString()
  @MaxLength(500)
  @IsOptional()
  physicalCondition?: string | null;

  @Transform(asSentence)
  @IsString()
  @MaxLength(300)
  @IsOptional()
  accessories?: string | null;

  @IsBoolean()
  @IsOptional()
  waivesQuote?: boolean;

  /** Opens the order as a warranty claim of a delivered order. */
  @IsUUID()
  @IsOptional()
  warrantyOfId?: string;

  /** Accepted for compatibility with the current frontend; parts are consumed via /consume-parts. */
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID('all', { each: true })
  @IsOptional()
  inventoryIds?: string[];
}
