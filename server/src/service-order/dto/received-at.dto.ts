import { IsDateString } from 'class-validator';

export class ReceivedAtDto {
  /** When the device came in, ISO 8601 with time zone. */
  @IsDateString({ strict: true }, { message: 'Indica la fecha de entrada' })
  receivedAt: string;
}
