import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToMany,
  ManyToOne,
  JoinColumn,
  Check,
  Index,
} from 'typeorm';
import {
  IsString,
  IsNumber,
  IsOptional,
  IsBoolean,
  Min,
  MaxLength,
  IsNotEmpty,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { ServiceOrder } from '../../service-order/entities/service-order.entity';
import { Model } from '../../models/entities/model.entity';
import { Inventory } from '../../inventory/entities/inventory.entity';

/**
 * Part quality of a price list entry, from the cheapest to the best (tarifas
 * 2026-12-04). «compatible» is the economic aftermarket part (LCD/Incell on
 * OLED phones); «compatible_premium» a better aftermarket one (hard OLED, a
 * premium battery); «oled_flexible» a soft OLED; «remanufacturada» an original
 * panel with new glass; «original» a genuine part (often pulled); and
 * «service_pack» a new genuine part from the maker's channel. Screens only
 * use «oled» and «original» (Daniel, 2026-12-28; see screen-qualities.ts).
 */
export const SERVICE_QUALITIES = [
  'compatible',
  'compatible_premium',
  'oled',
  'oled_flexible',
  'remanufacturada',
  'original',
  'service_pack',
] as const;
export type ServiceQuality = (typeof SERVICE_QUALITIES)[number];

/**
 * Columns that reveal Kemova's costs (part, reference, bench time, stock
 * link). They are `select: false`: no query loads them, whichever relation
 * brings the rate in (an order's `services`, a quote line…), unless the code
 * asks for them with `addSelect` — which only the owner's paths do
 * (security fix 2026-12-13, «Fase 1.5»).
 */
export const SERVICE_PRIVATE_COLUMNS = [
  'inventoryId',
  'labourMinutes',
  'partRef',
  'partCost',
  'marketMin',
  'marketMax',
  'marketMedian',
  'marketEvidence',
  'marketCheckedAt',
  'partCostManual',
  'b2bPrice',
] as const;

export const MARKET_EVIDENCE = [
  'comparable',
  'orientativa',
  'insuficiente',
] as const;
export type MarketEvidence = (typeof MARKET_EVIDENCE)[number];

/** The CHECK every table with a quality column uses. */
export const QUALITY_CHECK = SERVICE_QUALITIES.map((q) => `'${q}'`).join(', ');

@Entity('services')
@Check('CHK_services_part_cost', `"partCost" IS NULL OR "partCost" >= 0`)
@Check(
  'CHK_services_market',
  `("marketMin" IS NULL OR "marketMin" >= 0) AND ("marketMax" IS NULL OR "marketMax" >= 0) AND ("marketMedian" IS NULL OR "marketMedian" >= 0) AND ("marketEvidence" IS NULL OR "marketEvidence" IN ('comparable', 'orientativa', 'insuficiente'))`,
)
@Check('CHK_services_b2b_price', `"b2bPrice" IS NULL OR "b2bPrice" >= 0`)
@Check('CHK_services_quality', `"quality" IN (${QUALITY_CHECK})`)
export class Service {
  @PrimaryGeneratedColumn('uuid')
  @ApiProperty({
    description: 'ID único del servicio',
    example: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
  })
  id: string;

  @Column({ length: 100 })
  @IsString()
  @IsNotEmpty({ message: 'El nombre del servicio es obligatorio' })
  @MaxLength(100, { message: 'El nombre no puede exceder los 100 caracteres' })
  @ApiProperty({
    description: 'Nombre del servicio',
    example: 'Reparación de pantalla iPhone X',
  })
  name: string;

  @Column({ type: 'text' })
  @IsString()
  @IsOptional()
  @ApiProperty({
    description: 'Descripción detallada del servicio',
    example:
      'Reemplazo completo de pantalla para iPhone X, incluye pantalla original y garantía de 3 meses.',
    required: false,
  })
  description: string;

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'El precio debe ser un número con máximo 2 decimales' },
  )
  @Min(0, { message: 'El precio no puede ser negativo' })
  @ApiProperty({ description: 'Precio del servicio', example: 150000 })
  price: number;

  @Column({ nullable: true })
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

  @Column({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(50, { message: 'La categoría no puede exceder los 50 caracteres' })
  @ApiProperty({
    description: 'Categoría del servicio',
    example: 'Reparación de pantalla',
    required: false,
  })
  category?: string;

  @Column({ default: true })
  @IsBoolean()
  @ApiProperty({
    description: 'Indica si el servicio está disponible para los clientes',
    example: true,
  })
  available: boolean;

  /** The model this rate is for; null for general services such as a check-up. */
  @Index('IDX_services_model')
  @Column('uuid', { nullable: true })
  modelId: string | null;

  @ManyToOne(() => Model, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'modelId',
    foreignKeyConstraintName: 'FK_services_model',
  })
  model?: Model | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  quality: ServiceQuality | null;

  /**
   * A notice next to the quality that the store reads, e.g. «remanufacturada»
   * on an «original» rate whose part is refurbished. It survives a change of
   * quality by the screen consolidation (Daniel, 2026-12-30).
   */
  @Column({ type: 'varchar', length: 30, nullable: true })
  qualityNote: string | null;

  /** The inventory part it uses, so the price list can say whether it is in stock. */
  @Column('uuid', { nullable: true, select: false })
  inventoryId: string | null;

  @ManyToOne(() => Inventory, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'inventoryId',
    foreignKeyConstraintName: 'FK_services_inventory',
  })
  inventory?: Inventory | null;

  /** Created with a hypothetical price («Orientativo») until the owner sets it. */
  @Column({ default: false })
  estimatedPrice: boolean;

  /** Bench time of the repair, for the suggested price («Coste y margen»). */
  @Column({ type: 'int', nullable: true, select: false })
  labourMinutes: number | null;

  /** The supplier's reference of the part this rate is priced with. */
  @Column({ type: 'varchar', length: 40, nullable: true, select: false })
  partRef: string | null;

  /** What that part costs, before VAT, when the rate was priced (Daniel, 2026-12-05). */
  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    nullable: true,
    select: false,
  })
  partCost: string | null;

  /**
   * The owner typed that cost by hand (Daniel, 2026-12-28): it then wins over
   * the cost of the linked stock part, which may be out of date or be another
   * variant. Turning it off gives the stock part's cost back.
   */
  @Column({ type: 'boolean', default: false, select: false })
  partCostManual: boolean;

  /**
   * What Kemova invoices a partner store on the B2B model for this repair,
   * before VAT (Daniel, 2026-12-29). The rate's `price` stays the recommended
   * price for the customer. Private like the costs: only the owner reads it
   * here; the stores that use it get it through their own view.
   */
  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    nullable: true,
    select: false,
  })
  b2bPrice: string | null;

  /**
   * Whether a store on the B2B model sees and may use this rate (Daniel,
   * 2026-12-30). Not a secret: the owner switches it per rate so the stores are
   * not offered too many qualities. The owner and commission stores see all.
   */
  @Column({ type: 'boolean', default: true })
  b2bVisible: boolean;

  /**
   * Public market prices for this rate, with VAT, as a guide so Kemova does not
   * charge much more than the competition (Daniel, 2026-12-28). Public
   * information only; nobody is contacted. Owner only.
   */
  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    nullable: true,
    select: false,
  })
  marketMin: string | null;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    nullable: true,
    select: false,
  })
  marketMax: string | null;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    nullable: true,
    select: false,
  })
  marketMedian: string | null;

  /** How much to trust it: «comparable», «orientativa» or «insuficiente». */
  @Column({ type: 'varchar', length: 20, nullable: true, select: false })
  marketEvidence: MarketEvidence | null;

  @Column({ type: 'date', nullable: true, select: false })
  marketCheckedAt: string | null;

  @ManyToMany(() => ServiceOrder, (serviceOrder) => serviceOrder.services)
  serviceOrders: ServiceOrder[];

  @CreateDateColumn({ type: 'timestamp' })
  @ApiProperty({ description: 'Fecha de creación del registro' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamp' })
  @ApiProperty({ description: 'Fecha de última actualización del registro' })
  updatedAt: Date;
}
