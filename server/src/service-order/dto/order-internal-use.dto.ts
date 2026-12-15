import { IsBoolean } from 'class-validator';

/** Marks an order as the store's own internal work, or back as a normal one. */
export class OrderInternalUseDto {
  @IsBoolean()
  internalUse: boolean;
}
