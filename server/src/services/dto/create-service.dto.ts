import {
  IsString,
  IsNumber,
  IsOptional,
  IsBoolean,
  Min,
  MaxLength,
  IsNotEmpty,
  IsIn,
  IsUUID,
  ValidateIf,
  IsInt,
  Matches,
  Max,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  MARKET_EVIDENCE,
  SERVICE_QUALITIES,
  type MarketEvidence,
  type ServiceQuality,
} from '../entities/service.entity';

export class CreateServiceDto {
  @IsString()
  @IsNotEmpty({ message: 'El nombre del servicio es obligatorio' })
  @MaxLength(100, { message: 'El nombre no puede exceder los 100 caracteres' })
  @ApiProperty({
    description: 'Nombre del servicio',
    example: 'Reparación de pantalla iPhone X',
    required: true,
  })
  name: string;

  @IsString()
  @IsOptional()
  @ApiProperty({
    description: 'Descripción detallada del servicio',
    example:
      'Reemplazo completo de pantalla para iPhone X, incluye pantalla original y garantía de 3 meses.',
  })
  description: string;

  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'El precio debe ser un número con máximo 2 decimales' },
  )
  @Min(0, { message: 'El precio no puede ser negativo' })
  @Type(() => Number)
  @ApiProperty({
    description: 'Precio del servicio',
    example: 150000,
    required: true,
  })
  price: number;

  @IsOptional()
  @IsString()
  @MaxLength(50, {
    message: 'El tiempo estimado no puede exceder los 50 caracteres',
  })
  @ApiProperty({
    description: 'Tiempo estimado para completar el servicio',
    example: '2-3 horas',
    required: false,
  })
  estimatedTime?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50, { message: 'La categoría no puede exceder los 50 caracteres' })
  @ApiProperty({
    description: 'Categoría del servicio',
    example: 'Reparación de pantalla',
    required: false,
  })
  category?: string;

  @IsOptional()
  @IsBoolean()
  @ApiProperty({
    description: 'Indica si el servicio está disponible para los clientes',
    example: true,
    default: true,
    required: false,
  })
  // No initializer: PartialType copies it into UpdateServiceDto, and every
  // PATCH without «available» would make a withdrawn service available again.
  // The column's default makes a new service available.
  available?: boolean;

  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsUUID('4', { message: 'El modelo no es válido' })
  @ApiProperty({
    description: 'Modelo al que se aplica la tarifa; null si es general',
    required: false,
    nullable: true,
  })
  modelId?: string | null;

  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsIn(SERVICE_QUALITIES, {
    message: 'La calidad de la pieza no es válida',
  })
  @ApiProperty({ enum: SERVICE_QUALITIES, required: false, nullable: true })
  quality?: ServiceQuality | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(30, {
    message: 'El aviso de calidad no puede exceder los 30 caracteres',
  })
  @ApiProperty({
    description:
      'Aviso junto a la calidad que lee la tienda (p. ej. remanufacturada)',
    required: false,
    nullable: true,
  })
  qualityNote?: string | null;

  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsUUID('4', { message: 'La pieza de inventario no es válida' })
  @ApiProperty({
    description: 'Pieza de inventario que usa, para mostrar si hay stock',
    required: false,
    nullable: true,
  })
  inventoryId?: string | null;

  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt({ message: 'Los minutos de trabajo deben ser un número entero' })
  @Min(0, { message: 'Los minutos de trabajo no pueden ser negativos' })
  @Max(1440, { message: 'Los minutos de trabajo no pueden pasar de 1440' })
  @ApiProperty({
    description: 'Minutos de trabajo de la reparación, para el precio sugerido',
    required: false,
    nullable: true,
  })
  labourMinutes?: number | null;

  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'El precio de mercado debe tener como máximo 2 decimales' },
  )
  @Min(0, { message: 'El precio de mercado no puede ser negativo' })
  @Max(99999999, { message: 'El precio de mercado es demasiado alto' })
  @Type(() => Number)
  @ApiProperty({
    description: 'Precio de mercado con IVA (solo el propietario)',
    required: false,
    nullable: true,
  })
  marketMin?: number | null;

  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'El precio de mercado debe tener como máximo 2 decimales' },
  )
  @Min(0, { message: 'El precio de mercado no puede ser negativo' })
  @Max(99999999, { message: 'El precio de mercado es demasiado alto' })
  @Type(() => Number)
  @ApiProperty({
    description: 'Precio de mercado con IVA (solo el propietario)',
    required: false,
    nullable: true,
  })
  marketMax?: number | null;

  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'El precio de mercado debe tener como máximo 2 decimales' },
  )
  @Min(0, { message: 'El precio de mercado no puede ser negativo' })
  @Max(99999999, { message: 'El precio de mercado es demasiado alto' })
  @Type(() => Number)
  @ApiProperty({
    description: 'Precio de mercado con IVA (solo el propietario)',
    required: false,
    nullable: true,
  })
  marketMedian?: number | null;

  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsIn(MARKET_EVIDENCE, { message: 'La fiabilidad del mercado no es válida' })
  @ApiProperty({ enum: MARKET_EVIDENCE, required: false, nullable: true })
  marketEvidence?: MarketEvidence | null;

  @ValidateIf((_, v) => v !== null && v !== undefined)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'La fecha del mercado debe ser AAAA-MM-DD',
  })
  @ApiProperty({ required: false, nullable: true })
  marketCheckedAt?: string | null;

  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(40, {
    message: 'La referencia de la pieza no puede pasar de 40 caracteres',
  })
  @ApiProperty({
    description: 'Referencia del proveedor de la pieza (solo el propietario)',
    required: false,
    nullable: true,
  })
  partRef?: string | null;

  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'El coste de la pieza debe tener como máximo 2 decimales' },
  )
  @Min(0, { message: 'El coste de la pieza no puede ser negativo' })
  @Max(99999999, { message: 'El coste de la pieza es demasiado alto' })
  @Type(() => Number)
  @ApiProperty({
    description: 'Coste de la pieza SIN IVA (solo el propietario)',
    required: false,
    nullable: true,
  })
  partCost?: number | null;

  @IsOptional()
  @IsBoolean()
  @ApiProperty({
    description:
      'El coste lo ha escrito el propietario: manda sobre el de la pieza de inventario',
    required: false,
  })
  partCostManual?: boolean;

  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'El precio B2B debe tener como máximo 2 decimales' },
  )
  @Min(0, { message: 'El precio B2B no puede ser negativo' })
  @Max(99999999, { message: 'El precio B2B es demasiado alto' })
  @Type(() => Number)
  @ApiProperty({
    description:
      'Precio B2B SIN IVA: lo que Kemova factura a una tienda en modo B2B (solo el propietario)',
    required: false,
    nullable: true,
  })
  b2bPrice?: number | null;

  @IsOptional()
  @IsBoolean({ message: 'b2bVisible debe ser verdadero o falso' })
  @ApiProperty({
    description:
      'Si las tiendas en modo B2B ven y pueden usar esta tarifa (solo el propietario la cambia)',
    required: false,
  })
  b2bVisible?: boolean;
}
