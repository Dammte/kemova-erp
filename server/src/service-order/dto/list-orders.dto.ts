import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { ServiceStatus } from '../entities/service-order.entity';

/** Tabs of the order list: the open ones, each status, or everything. */
export const ORDER_TABS = ['open', 'all', ...Object.values(ServiceStatus)];
export type OrderTab = 'open' | 'all' | ServiceStatus;

/**
 * Quick views of the list (design R3 3.1): what needs doing today, over the
 * tab chosen.
 */
export const ORDER_VIEWS = [
  'urgent',
  'to_notify',
  'uncollected',
  'debt',
  'workshop',
];
export type OrderView =
  | 'urgent'
  | 'to_notify'
  | 'uncollected'
  | 'debt'
  | 'workshop';

/**
 * How the list is ordered (Daniel, 2026-12-10): newest first by default, to
 * see what comes in each day; oldest first; or most urgent first.
 */
export const ORDER_SORTS = [
  'newest',
  'oldest',
  'priority',
  // Daniel, 2026-12-18: the column headers sort too, each way.
  'code',
  'code_desc',
  'client',
  'client_desc',
  'device',
  'device_desc',
  'status',
  'status_desc',
  'total',
  'total_desc',
] as const;
export type OrderSort = (typeof ORDER_SORTS)[number];

export class ListOrdersDto {
  @IsOptional()
  @IsIn(ORDER_TABS)
  tab: OrderTab = 'open';

  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  /**
   * Design R5 A·04: quick views combine. «urgent,debt» is the orders that
   * are urgent and owe money.
   */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value.split(',').filter(Boolean)
      : Array.isArray(value)
        ? value
        : value,
  )
  @IsIn(ORDER_VIEWS, { each: true })
  view?: OrderView[];

  /** Only orders with money still owed (older links; same as view=debt). */
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  debt?: boolean;

  @IsOptional()
  @IsIn(ORDER_SORTS)
  sort: OrderSort = 'newest';

  /**
   * Daniel, 2026-12-18: statuses left out of the list (e.g. hide the
   * cancelled ones in «Todas»). Nothing is hidden by default.
   */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value.split(',').filter(Boolean)
      : Array.isArray(value)
        ? value
        : value,
  )
  @IsIn(Object.values(ServiceStatus), { each: true })
  hide?: ServiceStatus[];

  /** Only this store's orders, among the ones the actor sees. */
  @IsOptional()
  @IsUUID()
  store?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;
}
