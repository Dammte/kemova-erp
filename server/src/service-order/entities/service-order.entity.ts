import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  OneToMany,
  ManyToMany,
  JoinTable,
  JoinColumn,
  Index,
  DeleteDateColumn,
  Check,
} from 'typeorm';
import { Client } from '../../clients/entities/client.entity';
import { Device } from '../../devices/entities/device.entity';
import { Service } from '../../services/entities/service.entity';
import { ServiceHistory } from '../../service-history/entities/service-history.entity';
import { StickyNote } from '../../sticky-notes/entities/sticky-note.entity';
import {
  CommissionType,
  PricingModel,
  Store,
} from '../../stores/entities/store.entity';
import { OrderLine } from './order-line.entity';
import { OrderPayment } from './order-payment.entity';

export enum ServiceStatus {
  EN_PROGRESO = 'en_progreso',
  PENDIENTE_CLIENTE = 'pendiente_cliente',
  PENDIENTE_PIEZAS = 'pendiente_piezas',
  FINALIZADO = 'finalizado',
  ENTREGADO = 'entregado',
  CANCELADO = 'cancelado',
}

/**
 * What the customer reports when handing the device in. The intake offers
 * the symptoms; `connectivity`, `partial` and `working` are only kept for
 * older orders.
 */
export const ORDER_FAULTS = [
  'broken_screen',
  'battery',
  'not_turning_on',
  'liquid_damage',
  'connectivity',
  'slow_performance',
  'partial',
  'working',
  'other',
  'charging',
  'signal',
  'audio',
  'camera',
] as const;
export type OrderFault = (typeof ORDER_FAULTS)[number];

export enum Priority {
  LOW = 'low',
  MEDIUM = 'medium',
  HIGH = 'high',
  URGENT = 'urgent',
}

export enum PaymentStatus {
  PENDING = 'pending',
  PAID_PARTIAL = 'paid_partial',
  PAID = 'paid',
}

/** Checks done after the repair, offered as chips when finishing. */
export const ORDER_TESTS = [
  'touch',
  'cameras',
  'charging',
  'audio',
  'biometrics',
  'network',
] as const;
export type OrderTest = (typeof ORDER_TESTS)[number];

export enum OrderResult {
  REPAIRED = 'repaired',
  /** Finished without repair: the device goes back as it came in. */
  NOT_REPAIRED = 'not_repaired',
}

export enum PaymentMethod {
  CASH = 'cash',
  CARD = 'card',
  TRANSFER = 'transfer',
  BIZUM = 'bizum',
  OTHER = 'other',
}

/**
 * Where a device received at a partner store is, apart from the order status.
 * Orders taken in at the workshop have none.
 */
export enum OrderLocation {
  AT_STORE = 'at_store',
  TO_WORKSHOP = 'to_workshop',
  AT_WORKSHOP = 'at_workshop',
  TO_STORE = 'to_store',
  READY_AT_STORE = 'ready_at_store',
}

/** How the screens name each location. */
export const LOCATION_LABEL: Record<OrderLocation, string> = {
  [OrderLocation.AT_STORE]: 'En tienda (recepción)',
  [OrderLocation.TO_WORKSHOP]: 'Enviado al taller',
  [OrderLocation.AT_WORKSHOP]: 'En el taller',
  [OrderLocation.TO_STORE]: 'Enviado a tienda',
  [OrderLocation.READY_AT_STORE]: 'En tienda (listo para entregar)',
};

/**
 * The workshop's own status of a partner store's order while it has the
 * device (Daniel, 2026-12-02): apart from the order status, which is the
 * store's and the one its client sees. None if the device never went to the
 * workshop.
 */
export enum WorkshopStatus {
  RECEIVED = 'received',
  REPAIRING = 'repairing',
  WAITING_PART = 'waiting_part',
  REPAIRED = 'repaired',
  NOT_REPAIRED = 'not_repaired',
  RETURNED = 'returned',
}

export const WORKSHOP_STATUS_LABEL: Record<WorkshopStatus, string> = {
  [WorkshopStatus.RECEIVED]: 'Recibido',
  [WorkshopStatus.REPAIRING]: 'En reparación',
  [WorkshopStatus.WAITING_PART]: 'Esperando pieza',
  [WorkshopStatus.REPAIRED]: 'Reparado',
  [WorkshopStatus.NOT_REPAIRED]: 'No reparado',
  [WorkshopStatus.RETURNED]: 'Devuelto a la tienda',
};

@Entity('service_orders')
@Check(
  'CHK_service_orders_workshop_status',
  `"workshopStatus" IS NULL OR "workshopStatus" IN (${Object.values(
    WorkshopStatus,
  )
    .map((s) => `'${s}'`)
    .join(', ')})`,
)
@Check(
  'CHK_service_orders_pricing_model',
  `"pricingModel" IN ('commission', 'b2b') AND ("kemovaAmount" IS NULL OR ("pricingModel" = 'b2b' AND "kemovaAmount" >= 0))`,
)
@Check(
  'CHK_service_orders_location',
  `"location" IS NULL OR "location" IN (${Object.values(OrderLocation)
    .map((l) => `'${l}'`)
    .join(', ')})`,
)
@Check(
  'CHK_service_orders_amounts_nonnegative',
  `coalesce("totalPrice", 0) >= 0 AND coalesce("amountPaid", 0) >= 0`,
)
@Check('CHK_service_orders_number_positive', `"number" > 0`)
@Check(
  'CHK_service_orders_reported_faults',
  `"reportedFaults" <@ ARRAY[${ORDER_FAULTS.map((f) => `'${f}'`).join(', ')}]::text[]`,
)
@Check(
  'CHK_service_orders_tests_done',
  `"testsDone" <@ ARRAY[${ORDER_TESTS.map((t) => `'${t}'`).join(', ')}]::text[]`,
)
@Check(
  'CHK_service_orders_result',
  `"result" IS NULL OR "result" IN ('repaired', 'not_repaired')`,
)
@Check(
  'CHK_service_orders_not_repaired_reason',
  `"notRepairedReason" IS NULL OR "result" = 'not_repaired'`,
)
@Check(
  'CHK_service_orders_warranty_rejected',
  `"warrantyRejectedReason" IS NULL OR "warrantyOfId" IS NOT NULL`,
)
@Check(
  'CHK_service_orders_commission_override',
  `("commissionOverrideType" IS NULL AND "commissionOverrideValue" IS NULL) OR ("commissionOverrideType" = 'percent' AND "commissionOverrideValue" BETWEEN 0 AND 100) OR ("commissionOverrideType" = 'fixed' AND "commissionOverrideValue" >= 0)`,
)
@Index('IDX_service_orders_store_number', ['storeId', 'number'], {
  unique: true,
})
export class ServiceOrder {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** The store that took the device in. */
  @ManyToOne(() => Store, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'storeId',
    foreignKeyConstraintName: 'FK_service_orders_store',
  })
  store?: Store;

  @Column('uuid')
  storeId: string;

  /** Continuous per store, never reused. */
  @Column('int')
  number: number;

  /** What people read and search: store prefix + number (MP-0142). */
  @Index('IDX_service_orders_code', { unique: true })
  @Column({ length: 12 })
  code: string;

  // RESTRICT: deleting a client must never delete its orders (clients are soft-deleted).
  @ManyToOne(() => Client, (client) => client.serviceOrders, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'clientId' })
  client: Client;

  @Index()
  @Column('uuid')
  clientId: string;

  @ManyToOne(() => Device, (device) => device.serviceOrders, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'deviceId' })
  device: Device;

  @Index()
  @Column('uuid', { nullable: true })
  deviceId: string;

  @ManyToMany(() => Service, (service) => service.serviceOrders, {
    cascade: true,
  })
  @JoinTable({
    name: 'service_order_services',
    joinColumn: {
      name: 'serviceOrderId',
      referencedColumnName: 'id',
    },
    inverseJoinColumn: {
      name: 'serviceId',
      referencedColumnName: 'id',
    },
  })
  services: Service[];

  @Column({ type: 'enum', enum: Priority, default: Priority.MEDIUM })
  priority: Priority;

  @Column({ type: 'text', nullable: true })
  assignedTo?: string;

  @Column({
    type: 'enum',
    enum: ServiceStatus,
    default: ServiceStatus.PENDIENTE_CLIENTE,
  })
  status: ServiceStatus;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    default: 0,
    nullable: true,
  })
  totalPrice?: number;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    default: 0,
    nullable: true,
  })
  amountPaid?: number;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    default: 0,
    nullable: true,
  })
  balance?: number;

  @Column({
    type: 'enum',
    enum: PaymentStatus,
    default: PaymentStatus.PENDING,
    nullable: true,
  })
  paymentStatus?: PaymentStatus;

  @Column({ type: 'enum', enum: PaymentMethod, nullable: true })
  paymentMethod?: PaymentMethod;

  @Column({ type: 'text', nullable: true })
  observations: string;

  // ─── How the device came in (belongs to this visit, not to the device) ───
  @Column('text', { array: true, default: () => "'{}'" })
  reportedFaults: OrderFault[];

  /** Free detail of the fault ("Otro" or extra context). */
  @Column({ type: 'varchar', length: 500, nullable: true })
  faultNotes?: string | null;

  /** Scratches, cracks, missing screws… as found at intake. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  physicalCondition?: string | null;

  /** What the customer left with the device (case, charger, SIM…). */
  @Column({ type: 'varchar', length: 300, nullable: true })
  accessories?: string | null;

  /** The customer waived a written quote (RD 58/1988); prints skip "presupuesto válido". */
  @Column({ default: false })
  waivesQuote: boolean;

  /** Only for partner-store orders; moved by the shipments, never by hand. */
  @Column({ type: 'varchar', length: 20, nullable: true })
  location?: OrderLocation | null;

  /** See WorkshopStatus; set by the shipments and by the workshop. */
  @Column({ type: 'varchar', length: 20, nullable: true })
  workshopStatus?: WorkshopStatus | null;

  /**
   * The store's commission as it was when the order was delivered, and what
   * it came to; cleared if the order is reopened. None for workshop orders.
   */
  @Column({ type: 'varchar', length: 10, nullable: true })
  commissionType?: CommissionType | null;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  commissionValue?: string | null;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  commissionAmount?: string | null;

  /**
   * The store's pricing model when the order was created (Daniel,
   * 2026-12-29); a later change of the store's model leaves it alone.
   */
  @Column({ type: 'varchar', length: 10, default: PricingModel.COMMISSION })
  pricingModel: PricingModel;

  /**
   * B2B orders only: what Kemova invoices for the order, with VAT, frozen
   * when it is finished. `commissionAmount` is then what the store keeps:
   * the price it charged minus this.
   */
  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  kemovaAmount?: string | null;

  /**
   * This order's own commission, when it is not the store's (Daniel,
   * 2026-12-06: «si esa orden es de menos comisión, poder cambiarla ahí»).
   * Null: the store's commission applies.
   */
  @Column({ type: 'varchar', length: 10, nullable: true })
  commissionOverrideType?: CommissionType | null;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  commissionOverrideValue?: string | null;

  /** Set by the server when the order reaches "finalizado"; cleared if it is reopened. */
  @Column({ type: 'timestamptz', nullable: true })
  finishedAt?: Date | null;

  /** Set by the server when the order is handed back ("entregado"). */
  @Column({ type: 'timestamptz', nullable: true })
  deliveredAt?: Date | null;

  /** Why the order was cancelled; only kept while it is cancelled. */
  @Column({ type: 'varchar', length: 300, nullable: true })
  cancelReason?: string | null;

  /**
   * Daniel, 2026-12-06: when the client is expected (an order waiting on the
   * client), so the day's work keeps room for it. 00:00 Madrid means «todo el
   * día», no hour given. The Panel lists today's and tomorrow's.
   */
  @Column({ type: 'timestamptz', nullable: true })
  appointmentAt?: Date | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  appointmentNote?: string | null;

  /** What was done; optional (Daniel, 2026-12-13). */
  @Column({ type: 'varchar', length: 1000, nullable: true })
  workDone?: string | null;

  /**
   * Daniel, 2026-12-15: an order a store runs for its own account through the
   * system. It never counts in the store's invoice, commission or Finanzas.
   */
  @Column({ type: 'boolean', default: false })
  internalUse: boolean;

  /** Whether the receipt prints the work done; off unless asked for. */
  @Column({ type: 'boolean', default: false })
  workDoneOnReceipt: boolean;

  @Column('text', { array: true, default: () => "'{}'" })
  testsDone: OrderTest[];

  /** Only while finished or delivered; reopening the order clears it. */
  @Column({ type: 'varchar', length: 20, nullable: true })
  result?: OrderResult | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  notRepairedReason?: string | null;

  /** The delivered order this one is a warranty claim of. */
  @ManyToOne(() => ServiceOrder, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'warrantyOfId',
    foreignKeyConstraintName: 'FK_service_orders_warranty_of',
  })
  warrantyOf?: ServiceOrder | null;

  @Index('IDX_service_orders_warrantyOfId')
  @Column({ type: 'uuid', nullable: true })
  warrantyOfId?: string | null;

  /** Why the claim is not covered (the order is then charged normally). */
  @Column({ type: 'varchar', length: 300, nullable: true })
  warrantyRejectedReason?: string | null;

  @OneToMany(() => ServiceHistory, (history) => history.serviceOrder, {
    cascade: true,
  })
  serviceHistory: ServiceHistory[];

  /** Priced lines; they add up to totalPrice. Kept in step with `services`. */
  @OneToMany(() => OrderLine, (line) => line.order)
  lines?: OrderLine[];

  /** Charges and refunds; charges minus refunds equal amountPaid. */
  @OneToMany(() => OrderPayment, (payment) => payment.order)
  payments?: OrderPayment[];

  @OneToMany(() => StickyNote, (note) => note.orderService)
  stickyNotes: StickyNote[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  /** Soft delete: orders are never physically removed. */
  @DeleteDateColumn()
  deletedAt?: Date | null;
}
