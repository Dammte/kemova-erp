import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import {
  MODEL_DEVICE_TYPES,
  MODEL_SCREEN_TYPES,
  type ModelDeviceType,
  type ModelScreenType,
} from '../entities/model.entity';

/** PATCH /api/catalog/models/:id: rename, set the type, withdraw or restore. */
export class UpdateCatalogModelDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty({ message: 'Escribe el nombre del modelo' })
  @MaxLength(50, { message: 'El nombre no puede pasar de 50 caracteres' })
  name?: string;

  @IsOptional()
  @IsIn(MODEL_DEVICE_TYPES, { message: 'Tipo de equipo no válido' })
  deviceType?: ModelDeviceType;

  @IsOptional()
  @IsIn(MODEL_SCREEN_TYPES, { message: 'Tipo de pantalla no válido' })
  screenType?: ModelScreenType;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

/** POST /api/catalog/models/:id/merge: the duplicate that goes into :id. */
export class MergeModelsDto {
  @IsUUID('4', { message: 'Modelo no válido' })
  fromId: string;
}

/** POST /api/catalog/models: a model that is not in the catalogue yet. */
export class CreateCatalogModelDto {
  @IsUUID('4', { message: 'Elige la marca' })
  brandId: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty({ message: 'Escribe el nombre del modelo' })
  @MaxLength(50, { message: 'El nombre no puede pasar de 50 caracteres' })
  name: string;

  @IsOptional()
  @IsIn(MODEL_DEVICE_TYPES, { message: 'Tipo de equipo no válido' })
  deviceType?: ModelDeviceType;
}
