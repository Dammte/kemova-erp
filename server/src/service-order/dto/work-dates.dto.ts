import { IsDateString, IsOptional } from 'class-validator';

/** Daniel, 2026-12-18: the finish and delivery moments, when they must be moved. */
export class WorkDatesDto {
  /** When the work was finished, ISO 8601 with time zone. */
  @IsOptional()
  @IsDateString({ strict: true }, { message: 'Indica la fecha de fin' })
  finishedAt?: string;

  /** When the device was handed over, ISO 8601 with time zone. */
  @IsOptional()
  @IsDateString({ strict: true }, { message: 'Indica la fecha de entrega' })
  deliveredAt?: string;
}
