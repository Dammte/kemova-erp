import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { Store } from './store.entity';

/**
 * The grantee store sees the owner store's orders, and what hangs from them
 * (client, device, notes, history); with canEdit it may also change them.
 * It never reaches the owner's cash, commissions, templates or users. One
 * way only: the owner does not see the grantee's orders.
 */
@Entity('store_grants')
@Unique('UQ_store_grants_pair', ['granteeStoreId', 'ownerStoreId'])
@Check('CHK_store_grants_other_store', `"granteeStoreId" <> "ownerStoreId"`)
export class StoreGrant {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Store, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'granteeStoreId',
    foreignKeyConstraintName: 'FK_store_grants_grantee',
  })
  granteeStore?: Store;

  @Column('uuid')
  granteeStoreId: string;

  @ManyToOne(() => Store, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'ownerStoreId',
    foreignKeyConstraintName: 'FK_store_grants_owner',
  })
  ownerStore?: Store;

  @Column('uuid')
  ownerStoreId: string;

  @Column({ type: 'boolean', default: false })
  canEdit: boolean;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'grantedById',
    foreignKeyConstraintName: 'FK_store_grants_granted_by',
  })
  grantedBy?: User | null;

  @Column({ type: 'uuid', nullable: true })
  grantedById: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
