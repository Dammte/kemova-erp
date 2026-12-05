import {
  Check,
  Column,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * How a rate's price is suggested (Daniel, 2026-12-02, «Coste y margen»):
 * one row for the whole price list, which only the owner edits.
 */
@Entity('pricing_settings')
@Check('CHK_pricing_settings_single', `"id" = 1`)
export class PricingSettings {
  @PrimaryColumn({
    type: 'int',
    default: 1,
    primaryKeyConstraintName: 'PK_pricing_settings',
  })
  id: number;

  /** What an hour of bench work is charged, before VAT. */
  @Column({ type: 'decimal', precision: 8, scale: 2, default: 30 })
  labourPerHour: string;

  /** Added on top of the part's cost, in percent. */
  @Column({ type: 'int', default: 30 })
  partMarkupPct: number;

  /** Below this margin (on the price before VAT) a rate is flagged. */
  @Column({ type: 'int', default: 25 })
  minMarginPct: number;

  /** The month's fixed costs shared out per repair (rent, autónomo, gestoría…), before VAT. */
  @Column({ type: 'decimal', precision: 8, scale: 2, default: 0 })
  fixedCostPerRepair: string;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
