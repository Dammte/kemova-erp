import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsUUID,
} from 'class-validator';

/**
 * Turns many rates on or off at once (Tarifas › Lista, Daniel 2026-12-06).
 * Up to 1000 per call, so the body stays under the 100 KB JSON limit; the
 * screen sends bigger selections in parts.
 */
export class RatesAvailabilityDto {
  @ApiProperty({ type: [String], description: 'Tarifas a cambiar' })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(1000)
  @IsUUID('all', { each: true })
  ids: string[];

  @ApiProperty({ description: 'true: disponibles; false: no disponibles' })
  @IsBoolean()
  available: boolean;
}
