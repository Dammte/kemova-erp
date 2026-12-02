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

export class ListOrdersDto {
  @IsOptional()
  @IsIn(ORDER_TABS)
  tab: OrderTab = 'open';

  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsIn(ORDER_VIEWS)
  view?: OrderView;

  /** Only orders with money still owed (older links; same as view=debt). */
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  debt?: boolean;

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
