import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Generated,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Inventory } from '../../inventory/entities/inventory.entity';
import { User } from '../../users/entities/user.entity';
import { Supplier } from './supplier.entity';

/**
 * Daniel, 2026-12-06: parts sent back to a supplier.
 * - draft: being filled in; the stock does not change;
 * - sent: closed and sent; its parts left the stock;
 * - credited: the supplier's credit note is recorded.
 */
export const SUPPLIER_RETURN_STATUSES = ['draft', 'sent', 'credited'] as const;
export type SupplierReturnStatus = (typeof SUPPLIER_RETURN_STATUSES)[number];

/** Why a part goes back. */
export const RETURN_REASONS = [
  'unused',
  'wrong',
  'defective',
  'other',
] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];

/** Numeric money, read back as a plain decimal string ("12.5", not "12.5000"). */
const decimal = {
  to: (v?: string | null) => v,
  from: (v: string | null) => (v === null ? v : String(Number(v))),
};

@Entity('supplier_returns')
@Index('IDX_supplier_returns_supplier_status', ['supplierId', 'status'])
@Check(
  'CHK_supplier_returns_status',
  `"status" IN ('draft', 'sent', 'credited')`,
)
@Check(
  'CHK_supplier_returns_credit',
  `("status" = 'credited') = ("creditAmount" IS NOT NULL)`,
)
export class SupplierReturn {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** DV-0007; one sequence for every supplier. */
  @Index('IDX_supplier_returns_number', { unique: true })
  @Column()
  @Generated('increment')
  number: number;

  @ManyToOne(() => Supplier, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'supplierId',
    foreignKeyConstraintName: 'FK_supplier_returns_supplier',
  })
  supplier?: Supplier;

  @Column('uuid')
  supplierId: string;

  @Column({ type: 'varchar', length: 10, default: 'draft' })
  status: SupplierReturnStatus;

  @Column({ type: 'varchar', length: 300, nullable: true })
  note: string | null;

  /** The supplier's return number (RMA) or the parcel's tracking number. */
  @Column({ type: 'varchar', length: 60, nullable: true })
  trackingRef: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  sentAt: Date | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'sentById',
    foreignKeyConstraintName: 'FK_supplier_returns_sent_by',
  })
  sentBy?: User | null;

  @Column({ type: 'uuid', nullable: true })
  sentById: string | null;

  /** What the supplier credited, before VAT like the lines' cost. */
  @Column({
    type: 'decimal',
    precision: 12,
    scale: 2,
    nullable: true,
    transformer: decimal,
  })
  creditAmount: string | null;

  /** The credit note's number. */
  @Column({ type: 'varchar', length: 60, nullable: true })
  creditRef: string | null;

  @Column({ type: 'date', nullable: true })
  creditedOn: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'createdById',
    foreignKeyConstraintName: 'FK_supplier_returns_created_by',
  })
  createdBy?: User | null;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @OneToMany(() => SupplierReturnLine, (l) => l.supplierReturn)
  lines?: SupplierReturnLine[];
}

/**
 * A part going back. The name, reference and cost are kept as they were, so
 * the record still reads right if the part changes or is deleted.
 */
@Entity('supplier_return_lines')
@Index('IDX_supplier_return_lines_return', ['returnId'])
@Check(
  'CHK_supplier_return_lines_reason',
  `"reason" IN ('unused', 'wrong', 'defective', 'other')`,
)
@Check('CHK_supplier_return_lines_quantity', `"quantity" > 0`)
@Check('CHK_supplier_return_lines_cost', `"unitCost" >= 0`)
export class SupplierReturnLine {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => SupplierReturn, (r) => r.lines, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'returnId',
    foreignKeyConstraintName: 'FK_supplier_return_lines_return',
  })
  supplierReturn?: SupplierReturn;

  @Column('uuid')
  returnId: string;

  @ManyToOne(() => Inventory, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'inventoryId',
    foreignKeyConstraintName: 'FK_supplier_return_lines_inventory',
  })
  inventory?: Inventory | null;

  @Column({ type: 'uuid', nullable: true })
  inventoryId: string | null;

  @Column({ type: 'varchar', length: 20 })
  sku: string;

  @Column({ type: 'varchar', length: 100 })
  name: string;

  @Column('int')
  quantity: number;

  /** Cost of one unit before VAT, from the part's cost when it was added. */
  @Column({
    type: 'decimal',
    precision: 12,
    scale: 4,
    transformer: decimal,
  })
  unitCost: string;

  @Column({ type: 'varchar', length: 12 })
  reason: ReturnReason;

  /**
   * The part is in stock and leaves it when the return is sent. False for one
   * already out of stock (fitted in a repair and found faulty).
   */
  @Column({ type: 'boolean', default: true })
  fromStock: boolean;

  /** The supplier's order it was bought in, to quote in the claim. */
  @Column({ type: 'varchar', length: 40, nullable: true })
  orderRef: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  note: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
