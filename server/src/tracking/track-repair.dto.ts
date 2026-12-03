import { IsString, Matches, MaxLength } from 'class-validator';

export class TrackRepairDto {
  @IsString()
  @MaxLength(20)
  code: string;

  /** The last 4 digits of the phone the customer left at the store. */
  @Matches(/^\d{4}$/, {
    message: 'Escribe las 4 últimas cifras de tu teléfono',
  })
  phone: string;
}
