import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  SUPPLIER_ORDER_STATES,
  type SupplierOrderState,
} from '../entities/supplier-order.entity';
import type { ChosenState } from '../orders/supplier-orders.service';

export class ListSupplierOrdersDto {
  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @IsOptional()
  @IsIn(SUPPLIER_ORDER_STATES)
  state?: SupplierOrderState;

  /** The order's reference, or a line's reference or product. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  page?: number;
}

const CHOSEN: ChosenState[] = ['PENDIENTE', 'DESCARTADO', 'ANTERIOR'];

export class SupplierOrderStateDto {
  @IsIn(CHOSEN, {
    message: 'El estado debe ser pendiente, descartado o anterior',
  })
  state: ChosenState;
}

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;
const money = ({ value }: { value: unknown }) =>
  typeof value === 'number'
    ? String(value)
    : typeof value === 'string'
      ? value.trim().replace(',', '.')
      : value;

/** A line of an order typed by hand; prices are before tax. */
export class ManualOrderLineDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Cada línea necesita una descripción' })
  @MaxLength(150)
  description: string;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(40)
  ref?: string | null;

  @IsInt({ message: 'La cantidad es un número entero' })
  @Min(1, { message: 'La cantidad mínima es 1' })
  @Max(100_000)
  quantity: number;

  /** Cost of one unit, before tax. */
  @Transform(money)
  @Matches(/^\d{1,8}(\.\d{1,4})?$/, { message: 'Precio por unidad no válido' })
  unitPrice: string;
}

/** «Nuevo pedido»: an order bought from this supplier (or another) and typed by hand. */
export class CreateSupplierOrderDto {
  @IsUUID('4', { message: 'Proveedor no válido' })
  supplierId: string;

  /** The supplier's invoice or order number: kept once per supplier. */
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Indica el número de factura o de pedido' })
  @MaxLength(40)
  reference: string;

  @Transform(trim)
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Fecha no válida' })
  orderDate?: string | null;

  /** Carriage or other costs that are not a part, before tax. */
  @Transform(money)
  @IsOptional()
  @Matches(/^\d{1,8}(\.\d{1,2})?$/, { message: 'Gastos de envío no válidos' })
  shipping?: string;

  /** VAT % on the invoice; 21 if omitted, 0 for none. */
  @IsOptional()
  @Type(() => Number)
  @Min(0, { message: 'El IVA va de 0 a 100' })
  @Max(100, { message: 'El IVA va de 0 a 100' })
  vatPct?: number;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  payment?: string | null;

  @IsArray()
  @ArrayMinSize(1, { message: 'El pedido no tiene líneas' })
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ManualOrderLineDto)
  lines: ManualOrderLineDto[];
}
