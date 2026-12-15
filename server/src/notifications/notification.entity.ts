import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

export type NotificationKind =
  | 'part_received'
  | 'store_note'
  | 'part_late'
  | 'stock_short';

/**
 * Daniel, 2026-12-15: the owner's bell. One row per thing worth a look
 * (a part that arrived, a store's urgent note, a part to order from the
 * supplier). Only the administrator sees them.
 */
@Entity('notifications')
export class Notification {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 20 })
  kind: NotificationKind;

  @Column({ type: 'varchar', length: 150 })
  title: string;

  @Column({ type: 'text', nullable: true })
  body: string | null;

  /** The order it is about, to open it from the bell. */
  @Column({ type: 'uuid', nullable: true })
  orderId: string | null;

  /** The same event never makes two notifications. */
  @Index('UQ_notifications_dedupe', { unique: true })
  @Column({ type: 'varchar', length: 100, nullable: true })
  dedupeKey: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  readAt: Date | null;
}
