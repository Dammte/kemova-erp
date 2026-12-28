import {
  ManyToOne,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  JoinColumn,
  Check,
} from 'typeorm';
import { Brand } from '../../brands/entities/brand.entity';
import { Entity } from 'typeorm/decorator/entity/Entity';

export const MODEL_DEVICE_TYPES = [
  'movil',
  'tablet',
  'computador',
  'otro',
] as const;
export type ModelDeviceType = (typeof MODEL_DEVICE_TYPES)[number];

/**
 * The screen the model leaves the factory with (Daniel, 2026-12-28). It names
 * the first screen quality of its rates: «Oled» for an OLED phone, «LCD» for
 * one that is LCD from the factory (iPhone 11, XR, most iPads…).
 */
export const MODEL_SCREEN_TYPES = ['oled', 'lcd'] as const;
export type ModelScreenType = (typeof MODEL_SCREEN_TYPES)[number];

@Entity('model')
@Check(
  'CHK_model_device_type',
  `"deviceType" IN ('movil', 'tablet', 'computador', 'otro')`,
)
@Check('CHK_model_screen_type', `"screenType" IN ('oled', 'lcd')`)
export class Model {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Brand, (brand) => brand.model)
  @JoinColumn({ name: 'brandId' })
  brand: Brand;

  @Column('uuid', { nullable: true })
  brandId?: string;

  @Column({ length: 50 })
  name: string;

  /**
   * Design R2 3.8: the device type proposed at intake for this model
   * (movil, tablet, computador, otro); null while nobody has set it.
   */
  @Column({ type: 'varchar', length: 20, nullable: true })
  deviceType: ModelDeviceType | null;

  /** «oled» unless the model is LCD from the factory. */
  @Column({ type: 'varchar', length: 10, default: 'oled' })
  screenType: ModelScreenType;

  /** A withdrawn model is not offered at intake; its devices and rates stay. */
  @Column({ default: true })
  active: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
