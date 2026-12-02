import { IsEnum } from 'class-validator';
import { WorkshopStatus } from '../entities/service-order.entity';

export class WorkshopStatusDto {
  @IsEnum(WorkshopStatus)
  status: WorkshopStatus;
}
