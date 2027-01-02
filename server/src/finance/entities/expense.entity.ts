import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** What a cost is, to group them in Finanzas. */
export enum ExpenseCategory {
  RENT = 'rent',
  SOCIAL_SECURITY = 'social_security',
  ADVISOR = 'advisor',
  SUPPLIES = 'supplies',
  TOOLS = 'tools',
  MARKETING = 'marketing',
  OTHER = 'other',
}

export const EXPENSE_CATEGORIES = Object.values(ExpenseCategory);
const categories = EXPENSE_CATEGORIES.map((c) => `'${c}'`).join(', ');

/**
 * Finanzas (Daniel, 2026-12-06): a cost that comes back every month, such as
 * the rent or the autónomo fee. Each month gets its own expense, created on
 * its own as «pendiente» until it is marked paid.
 */
@Entity('recurring_expenses')
@Check('CHK_recurring_expenses_category', `"category" IN (${categories})`)
@Check('CHK_recurring_expenses_amount', `"amount" > 0`)
@Check('CHK_recurring_expenses_vat', `"vatPct" IN (0, 4, 10, 21)`)
@Check('CHK_recurring_expenses_irpf', `"irpfPct" IN (0, 7, 15, 19, 21)`)
@Check('CHK_recurring_expenses_day', `"dayOfMonth" BETWEEN 1 AND 28`)
export class RecurringExpense {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 80 })
  concept: string;

  @Column({ type: 'varchar', length: 20 })
  category: ExpenseCategory;

  /** Before VAT. */
  @Column({ type: 'decimal', precision: 10, scale: 2 })
  amount: string;

  @Column({ type: 'smallint', default: 21 })
  vatPct: number;

  /**
   * IRPF withholding (modelo 115) on the amount before VAT, 0 when none. It
   * is kept from what is paid to the supplier and paid to Hacienda instead;
   * it changes neither the cost nor the VAT.
   */
  @Column({ type: 'smallint', default: 0 })
  irpfPct: number;

  @Column({ type: 'smallint', default: 1 })
  dayOfMonth: number;

  /** AAAA-MM: the first month it is due. */
  @Column({ type: 'varchar', length: 7 })
  startMonth: string;

  /** AAAA-MM: the last month, or null while it lasts. */
  @Column({ type: 'varchar', length: 7, nullable: true })
  endMonth: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

export enum ExpenseStatus {
  PENDING = 'pending',
  PAID = 'paid',
}

/** One cost of the business: a month of a recurring one, or a one-off. */
@Entity('expenses')
@Check('CHK_expenses_category', `"category" IN (${categories})`)
@Check('CHK_expenses_amount', `"amount" > 0`)
@Check('CHK_expenses_vat', `"vatPct" IN (0, 4, 10, 21)`)
@Check('CHK_expenses_irpf', `"irpfPct" IN (0, 7, 15, 19, 21)`)
@Check('CHK_expenses_status', `"status" IN ('pending', 'paid')`)
@Index('UQ_expenses_recurring_month', ['recurringId', 'month'], {
  unique: true,
  where: '"recurringId" IS NOT NULL',
})
@Index('IDX_expenses_date', ['date'])
export class Expense {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 80 })
  concept: string;

  @Column({ type: 'varchar', length: 20 })
  category: ExpenseCategory;

  /** The day it is due or was paid, AAAA-MM-DD. */
  @Column({ type: 'date' })
  date: string;

  /** AAAA-MM of `date`. */
  @Column({ type: 'varchar', length: 7 })
  month: string;

  /** Before VAT. */
  @Column({ type: 'decimal', precision: 10, scale: 2 })
  amount: string;

  @Column({ type: 'smallint', default: 21 })
  vatPct: number;

  /**
   * IRPF withholding (modelo 115) on the amount before VAT, 0 when none. It
   * is kept from what is paid to the supplier and paid to Hacienda instead;
   * it changes neither the cost nor the VAT.
   */
  @Column({ type: 'smallint', default: 0 })
  irpfPct: number;

  @Column({ type: 'varchar', length: 10, default: ExpenseStatus.PENDING })
  status: ExpenseStatus;

  @Column({ type: 'date', nullable: true })
  paidOn: string | null;

  @ManyToOne(() => RecurringExpense, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'recurringId',
    foreignKeyConstraintName: 'FK_expenses_recurring',
  })
  recurring?: RecurringExpense | null;

  @Column({ type: 'uuid', nullable: true })
  recurringId: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  note: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
