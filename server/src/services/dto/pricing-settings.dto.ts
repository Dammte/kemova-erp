import { IsInt, IsNumber, IsOptional, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';

/** PUT /services/pricing: the rule behind the suggested prices. */
export class PricingSettingsDto {
  @Type(() => Number)
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'La mano de obra debe ser un importe con 2 decimales' },
  )
  @Min(0, { message: 'La mano de obra no puede ser negativa' })
  @Max(999, { message: 'La mano de obra no puede pasar de 999 € la hora' })
  labourPerHour: number;

  @Type(() => Number)
  @IsInt({ message: 'El margen sobre la pieza debe ser un número entero' })
  @Min(0, { message: 'El margen sobre la pieza no puede ser negativo' })
  @Max(500, { message: 'El margen sobre la pieza no puede pasar del 500 %' })
  partMarkupPct: number;

  @Type(() => Number)
  @IsInt({ message: 'El margen mínimo debe ser un número entero' })
  @Min(0, { message: 'El margen mínimo no puede ser negativo' })
  @Max(95, { message: 'El margen mínimo no puede pasar del 95 %' })
  minMarginPct: number;

  /** Left out: kept as it is. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'Los gastos fijos deben ser un importe con 2 decimales' },
  )
  @Min(0, { message: 'Los gastos fijos no pueden ser negativos' })
  @Max(500, {
    message: 'Los gastos fijos no pueden pasar de 500 € por reparación',
  })
  fixedCostPerRepair?: number;
}
