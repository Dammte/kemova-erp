import { IsBoolean } from 'class-validator';

/** «Ver» (false) or «Ver y editar» (true). */
export class SetStoreGrantDto {
  @IsBoolean()
  canEdit: boolean;
}
