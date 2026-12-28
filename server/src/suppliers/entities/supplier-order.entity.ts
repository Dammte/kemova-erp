import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { PurchaseInvoice } from '../../inventory/entities/purchase-invoice.entity';
import { User } from '../../users/entities/user.entity';
import { Supplier } from './supplier.entity';

/**
 * Where an order stands for Kemova (not for the supplier):
 * - PENDIENTE: bought, waiting for the parcel;
 * - RECIBIDO: checked and into stock;
 * - DESCARTADO: will not be received (cancelled, returned…);
 * - ANTERIOR: already in the history the first time it was read, so it was
 *   received before the ERP knew about it.
 */
export const SUPPLIER_ORDER_STATES = [
  'PENDIENTE',
  'RECIBIDO',
  'DESCARTADO',
  'ANTERIOR',
] as const;
export type SupplierOrderState = (typeof SUPPLIER_ORDER_STATES)[number];

/** Where the order came from: read from the supplier's website, or typed by hand. */
export const SUPPLIER_ORDER_SOURCES = ['WEB', 'MANUAL'] as const;
export type SupplierOrderSource = (typeof SUPPLIER_ORDER_SOURCES)[number];

/** Numeric money, read back as a plain decimal string ("12.5", not "12.5000"). */
const money = {
  type: 'decimal' as const,
  precision: 12,
  scale: 4,
  nullable: true,
  transformer: {
    to: (v?: string | null) => v,
    from: (v: string | null) => (v === null ? v : String(Number(v))),
  },
};

/** An order read from a supplier's website. Each one is kept once. */
@Entity('supplier_orders')
@Index('UQ_supplier_orders_external', ['supplierId', 'externalId'], {
  unique: true,
})
@Index('UQ_supplier_orders_manual_reference', ['supplierId', 'reference'], {
  unique: true,
  where: `"source" = 'MANUAL'`,
})
@Index('IDX_supplier_orders_state', ['state', 'orderDate'])
@Check('CHK_supplier_orders_source', `"source" IN ('WEB', 'MANUAL')`)
@Check(
  'CHK_supplier_orders_web_id',
  `"source" <> 'WEB' OR ("externalId" IS NOT NULL AND "detailUrl" IS NOT NULL)`,
)
@Check(
  'CHK_supplier_orders_state',
  `"state" IN ('PENDIENTE', 'RECIBIDO', 'DESCARTADO', 'ANTERIOR')`,
)
export class SupplierOrder {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Supplier, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'supplierId',
    foreignKeyConstraintName: 'FK_supplier_orders_supplier',
  })
  supplier?: Supplier;

  @Column('uuid')
  supplierId: string;

  @Column({ type: 'varchar', length: 10, default: 'WEB' })
  source: SupplierOrderSource;

  /** The supplier's id for the order (id_order in PrestaShop); null if typed by hand. */
  @Column({ type: 'varchar', length: 40, nullable: true })
  externalId: string | null;

  /** The order's reference as the supplier shows it. */
  @Column({ type: 'varchar', length: 40 })
  reference: string;

  @Column({ type: 'date', nullable: true })
  orderDate: string | null;

  @Column(money)
  total: string | null;

  @Column({ type: 'varchar', length: 80, nullable: true })
  payment: string | null;

  /** The status on the supplier's website («Enviado», «Entregado»…). */
  @Column({ type: 'varchar', length: 80, nullable: true })
  supplierStatus: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  invoiceUrl: string | null;

  /** The order's page on the supplier's website; null if typed by hand. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  detailUrl: string | null;

  /** Carriage and other costs that are not a part, before tax (typed orders). */
  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  shipping: string;

  /** VAT % the order's invoice carries (typed orders; read ones are taken at 21). */
  @Column({ type: 'decimal', precision: 5, scale: 2, default: 21 })
  vatPct: string;

  /** False when it was only counted in Finanzas and its parts did not enter stock. */
  @Column({ type: 'boolean', default: true })
  inStock: boolean;

  @Column({ type: 'varchar', length: 12 })
  state: SupplierOrderState;

  /** When its lines were read; null = not yet (an ANTERIOR order). */
  @Column({ type: 'timestamptz', nullable: true })
  linesReadAt: Date | null;

  /** The stock entry made when it was received (RECIBIDO). */
  @ManyToOne(() => PurchaseInvoice, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'purchaseInvoiceId',
    foreignKeyConstraintName: 'FK_supplier_orders_invoice',
  })
  purchaseInvoice?: PurchaseInvoice | null;

  @Column({ type: 'uuid', nullable: true })
  purchaseInvoiceId: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  receivedAt: Date | null;

  /** Who checked the parcel and confirmed it. */
  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'receivedById',
    foreignKeyConstraintName: 'FK_supplier_orders_received_by',
  })
  receivedBy?: User | null;

  @Column({ type: 'uuid', nullable: true })
  receivedById: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @OneToMany(() => SupplierOrderLine, (l) => l.order)
  lines?: SupplierOrderLine[];
}

/** A line of the order, as the supplier's page shows it. */
@Entity('supplier_order_lines')
@Index('IDX_supplier_order_lines_order', ['orderId'])
export class SupplierOrderLine {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => SupplierOrder, (o) => o.lines, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'orderId',
    foreignKeyConstraintName: 'FK_supplier_order_lines_order',
  })
  order?: SupplierOrder;

  @Column('uuid')
  orderId: string;

  /** Its place on the supplier's page, from 0. */
  @Column('int')
  position: number;

  @Column({ type: 'varchar', length: 150 })
  description: string;

  @Column({ type: 'varchar', length: 40, nullable: true })
  ref: string | null;

  /** The product's page, or a search for its reference, on the supplier's website. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  productUrl: string | null;

  @Column('int')
  quantity: number;

  @Column(money)
  unitPrice: string | null;

  @Column(money)
  lineTotal: string | null;
}
