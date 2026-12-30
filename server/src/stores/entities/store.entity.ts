import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** How a partner store earns from each device it takes in. */
export enum CommissionType {
  /** A percentage of the order's price. */
  PERCENT = 'percent',
  /** A fixed amount per device. */
  FIXED = 'fixed',
}

/**
 * How a partner store is paid for its orders (Daniel, 2026-12-29). Under
 * «commission» it keeps a fixed or percent commission of the price it sets,
 * and Kemova invoices the rest. Under «b2b» Kemova invoices a fixed price per
 * repair (the rate's B2B price) and the store keeps whatever it charges
 * above it; the commission is then only the fallback for lines with no B2B
 * price.
 */
export enum PricingModel {
  COMMISSION = 'commission',
  B2B = 'b2b',
}

/**
 * How often Kemova invoices a partner store (Daniel, 2026-12-03): a draft
 * per month, or one each time an order is delivered. Odoo issues the invoice.
 */
export enum BillingPeriod {
  MONTHLY = 'monthly',
  WEEKLY = 'weekly',
  PER_ORDER = 'per_order',
}

/** Legal minimum warranty of a repair in Spain (RD 58/1988). */
export const MIN_WARRANTY_DAYS = 90;

/**
 * A shop that takes devices in. The main store is Kemova's workshop, where
 * repairs happen; the others are partner reception points.
 */
@Entity('stores')
// At most one workshop.
@Index('IDX_stores_single_main', ['isMain'], {
  unique: true,
  where: '"isMain"',
})
@Check('CHK_stores_prefix', `"prefix" ~ '^[A-Z]{2,4}$'`)
@Check('CHK_stores_warranty_days', `"warrantyDays" >= 90`)
@Check('CHK_stores_cash_hours', `"cashClosesAt" > "cashOpensAt"`)
@Check('CHK_stores_cash_float', `"cashFloat" >= 0`)
@Check(
  'CHK_stores_commission',
  `("commissionType" IS NULL AND "commissionValue" IS NULL) OR ("commissionType" = 'percent' AND "commissionValue" BETWEEN 0 AND 100) OR ("commissionType" = 'fixed' AND "commissionValue" >= 0)`,
)
@Check(
  'CHK_stores_commission_low',
  `("commissionLowBelow" IS NULL AND "commissionLowType" IS NULL AND "commissionLowValue" IS NULL) OR ("commissionLowBelow" > 0 AND (("commissionLowType" = 'percent' AND "commissionLowValue" BETWEEN 0 AND 100) OR ("commissionLowType" = 'fixed' AND "commissionLowValue" >= 0)))`,
)
@Check('CHK_stores_pricing_model', `"pricingModel" IN ('commission', 'b2b')`)
@Check(
  'CHK_stores_b2b_fallback',
  `"pricingModel" = 'commission' OR ("commissionType" IS NOT NULL AND NOT "isMain")`,
)
@Check(
  'CHK_stores_billing_period',
  `"billingPeriod" IN ('monthly', 'weekly', 'per_order')`,
)
export class Store {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 80 })
  name: string;

  @Column({ length: 80 })
  city: string;

  /** Order-number prefix (MP-0142). A change applies to new orders; old codes stay. */
  @Index('IDX_stores_prefix', { unique: true })
  @Column({ length: 4 })
  prefix: string;

  /** Printed on tickets. */
  @Column({ type: 'varchar', length: 150, nullable: true })
  address: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  phone: string | null;

  /** Printed with the phone; not printed when empty. */
  @Column({ type: 'varchar', length: 150, nullable: true })
  email: string | null;

  /** Legal name and tax id for the printouts; not printed when empty. */
  @Column({ type: 'varchar', length: 150, nullable: true })
  legalName: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  taxId: string | null;

  /** The till day opens and closes by itself at these hours ("HH:MM:SS"). */
  @Column({ type: 'time', default: '09:00:00' })
  cashOpensAt: string;

  @Column({ type: 'time', default: '20:00:00' })
  cashClosesAt: string;

  /** Cash in the till on its first day; later days carry the expected amount over. */
  @Column({ type: 'decimal', precision: 10, scale: 2, default: 0 })
  cashFloat: string;

  /** Warranty of its repairs, counted from delivery; never under the legal 90 days. */
  @Column({ type: 'int', default: MIN_WARRANTY_DAYS })
  warrantyDays: number;

  /**
   * The partner store's commission, copied onto each order when it is
   * delivered; changing it never alters orders already delivered. None for
   * the workshop.
   */
  @Column({ type: 'varchar', length: 10, nullable: true })
  commissionType: CommissionType | null;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  commissionValue: string | null;

  /**
   * Daniel, 2026-12-10: orders priced below this many euros take the low
   * commission below instead of the normal one. All three or none.
   */
  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  commissionLowBelow: string | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  commissionLowType: CommissionType | null;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  commissionLowValue: string | null;

  /**
   * Chosen when the store is created (Daniel, 2026-12-29). Changing it only
   * affects the orders created afterwards: each order keeps the model it
   * was created under.
   */
  @Column({ type: 'varchar', length: 10, default: PricingModel.COMMISSION })
  pricingModel: PricingModel;

  /** When its invoice drafts are put together; ignored for the workshop. */
  @Column({ type: 'varchar', length: 10, default: BillingPeriod.MONTHLY })
  billingPeriod: BillingPeriod;

  /** Exactly one store is the workshop: it holds the stock and does repairs. */
  @Column({ default: false })
  isMain: boolean;

  /** Next order number to hand out; taken under a row lock when an order is created. */
  @Column({ type: 'int', default: 1 })
  nextOrderNumber: number;

  /** Next quote number, handed out the same way (MP-P0031). */
  @Column({ type: 'int', default: 1 })
  nextQuoteNumber: number;

  /** An inactive store takes no new orders and its users cannot sign in. */
  @Column({ default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
