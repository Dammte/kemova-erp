import { IsString, Matches, MaxLength } from 'class-validator';

export class TrackRepairDto {
  @IsString()
  @MaxLength(20)
  code: string;

  /**
   * The whole phone the customer left at the store (Daniel, 2026-12-06: the
   * last 4 digits confused people). Spaces, dashes and +34 are fine.
   */
  @IsString()
  @MaxLength(25)
  @Matches(/^[\d\s+().-]*$/, { message: 'Escribe tu teléfono completo' })
  @Matches(/^\D*(\d\D*){9,15}$/, {
    message: 'Escribe tu teléfono completo',
  })
  phone: string;
}

export class LocateRepairDto {
  @IsString()
  @MaxLength(20)
  code: string;
}
