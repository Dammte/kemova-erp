import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { Store } from './store.entity';

export enum InvoiceReportStatus {
  /** Being checked: orders can still be left out. */
  REVIEW = 'review',
  /** Checked: its lines are frozen, waiting to be typed into Odoo. */
  READY = 'ready',
  /** Invoiced in Odoo, with the invoice number Odoo gave it. */
  REGISTERED = 'registered',
}

/**
 * One order of a frozen report, as it stood when it was marked ready: the day
 * the workshop finished it and its price (Daniel, 2026-12-10).
 */
export interface InvoiceReportLine {
  orderId: string;
  orderCode: string;
  finishedAt: string;
  device: string | null;
  price: string;
  commissionAmount: string;
  /**
   * How the order was priced (Daniel, 2026-12-29). On a B2B order
   * `commissionAmount` is the price minus what Kemova invoices, so it can be
   * negative; missing on lines frozen before: commission.
   */
  pricingModel?: 'commission' | 'b2b';
  /** Left out of the invoice, and why. */
  excluded?: { reason: string } | null;
  /**
   * A correction line (Daniel, 2026-12-12), not an order: `price` is its signed
   * amount, `orderId` its own id, and `orderId` of the order it corrects, if any.
   */
  adjustment?: { description: string; orderId: string | null } | null;
}

/**
 * A line frozen before 2026-12-10, when orders were invoiced on delivery for
 * what was collected: read as the day and amount it was invoiced for.
 */
export type StoredReportLine = InvoiceReportLine & {
  deliveredAt?: string;
  amountPaid?: string;
};

/**
 * Facturación (Daniel, 2026-12-06): what Kemova invoices a partner store for
 * a month, checked before it goes to Odoo. While in review the lines come
 * from the month's finished orders minus the ones left out; once ready they
 * are frozen here, so later edits to an order do not change what was sent.
 */
@Entity('invoice_reports')
@Unique('UQ_invoice_reports_store_month', ['storeId', 'month'])
@Check(
  'CHK_invoice_reports_status',
  `"status" IN ('review', 'ready', 'registered')`,
)
export class InvoiceReport {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Store, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'storeId',
    foreignKeyConstraintName: 'FK_invoice_reports_store',
  })
  store?: Store;

  @Column('uuid')
  storeId: string;

  /** The period's key: AAAA-MM, an ISO week AAAA-Www or one order O-código. */
  @Column({ type: 'varchar', length: 40 })
  month: string;

  @Column({ type: 'varchar', length: 12, default: InvoiceReportStatus.REVIEW })
  status: InvoiceReportStatus;

  /** Frozen when marked ready; null while in review. */
  @Column({ type: 'jsonb', nullable: true })
  lines: StoredReportLine[] | null;

  /** The Odoo invoice number(s), as Odoo gave them. */
  @Column({ type: 'varchar', length: 120, nullable: true })
  odooRef: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  note: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'createdById',
    foreignKeyConstraintName: 'FK_invoice_reports_user',
  })
  createdBy?: User | null;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  readyAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  registeredAt: Date | null;

  @OneToMany(() => InvoiceExclusion, (e) => e.report)
  exclusions?: InvoiceExclusion[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

/** An order left out of a report, and why. */
@Entity('invoice_exclusions')
@Unique('UQ_invoice_exclusions_report_order', ['reportId', 'orderId'])
export class InvoiceExclusion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => InvoiceReport, (r) => r.exclusions, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'reportId',
    foreignKeyConstraintName: 'FK_invoice_exclusions_report',
  })
  report?: InvoiceReport;

  @Column('uuid')
  reportId: string;

  /** No foreign key: a deleted order still explains a closed report. */
  @Column('uuid')
  orderId: string;

  @Column({ type: 'varchar', length: 200 })
  reason: string;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}

/**
 * A correction on a report (Daniel, 2026-12-12): a signed amount, with VAT as
 * the order prices, added to the store's invoice of a later month to repair
 * what an already invoiced order got wrong. Negative cancels.
 */
@Entity('invoice_adjustments')
@Check('CHK_invoice_adjustments_amount', `"amount" <> 0`)
export class InvoiceAdjustment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => InvoiceReport, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'reportId',
    foreignKeyConstraintName: 'FK_invoice_adjustments_report',
  })
  report?: InvoiceReport;

  @Column('uuid')
  reportId: string;

  /** The order it corrects, if any (no foreign key, like the exclusions). */
  @Column({ type: 'uuid', nullable: true })
  orderId: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  orderCode: string | null;

  @Column({ type: 'varchar', length: 200 })
  description: string;

  @Column({ type: 'numeric', precision: 12, scale: 2 })
  amount: string;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
