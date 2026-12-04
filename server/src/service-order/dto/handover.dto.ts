import { IsIn } from 'class-validator';
import type { Handover } from '../workshop-status';

export class HandoverDto {
  @IsIn(['workshop', 'store'])
  to: Handover;
}
