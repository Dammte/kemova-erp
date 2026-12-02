import {
  PrimaryGeneratedColumn,
  Index,
  Column,
  Entity,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  Check,
} from 'typeorm';

/** What the supplier's search said about a part's reference, the last time it was read. */
export const SUPPLIER_COST_STATUSES = [
  'OK',
  'NO_ENCONTRADA',
  'AMBIGUA',
  'SIN_PRECIO',
] as const;
export type SupplierCostStatus = (typeof SUPPLIER_COST_STATUSES)[number];

const decimal = {
  to: (v?: string | null) => v,
  from: (v: string | null) => (v === null ? v : String(Number(v))),
};

@Entity('inventory')
@Check('CHK_inventory_stock_nonnegative', `"stock" IS NULL OR "stock" >= 0`)
@Check(
  'CHK_inventory_supplier_cost_status',
  `"supplierCostStatus" IS NULL OR "supplierCostStatus" IN (${SUPPLIER_COST_STATUSES.map((s) => `'${s}'`).join(', ')})`,
)
export class Inventory {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column({ length: 20 })
  sku: string;

  @Column({ length: 100 })
  name: string;

  @Column({ length: 150, nullable: true })
  description?: string;

  @Column({ length: 50, nullable: true })
  imagePath?: string;

  @Column({ length: 50, nullable: true })
  brand?: string;

  @Column({ length: 50, nullable: true })
  category?: string;

  @Column({ length: 50, nullable: true })
  model?: string;

  @Column({ length: 50, nullable: true })
  ubication?: string;

  @Column({ length: 50, nullable: true })
  provider?: string;

  @Column({ type: 'int', nullable: true })
  stock?: number;

  @Column({ type: 'int', nullable: true })
  minimalStock?: number;

  @Column({ type: 'decimal', nullable: true })
  salesPrice?: number;

  /** Numeric; read back as a plain decimal string ("12.5", not "12.5000"). */
  @Column({
    type: 'decimal',
    precision: 12,
    scale: 4,
    nullable: true,
    transformer: decimal,
  })
  costPrice?: string;

  /** Its reference at the supplier named in `provider`, read by «Actualizar costes». */
  @Column({ type: 'varchar', length: 40, nullable: true })
  supplierRef?: string | null;

  /**
   * What the supplier asks for it today, without VAT. Apart from costPrice,
   * the average its purchases left, which values the stock.
   */
  @Column({
    type: 'decimal',
    precision: 12,
    scale: 4,
    nullable: true,
    transformer: decimal,
  })
  supplierCost?: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  supplierCostAt?: Date | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  supplierCostStatus?: SupplierCostStatus | null;

  @Column({ length: 50, nullable: true })
  createdBy?: string;

  @Column({ length: 50, nullable: true })
  updatedBy?: string;

  @CreateDateColumn({ type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamp', nullable: true })
  deletedAt: Date;
}
