import { Transform } from 'class-transformer';
import { asName } from '../../common/text-format';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  Length,
} from 'class-validator';
import { UserRole } from '../entities/user.entity';

/** Email, username and password are not editable here on purpose. */
export class UpdateUserDto {
  @Transform(asName)
  @IsString()
  @Length(3, 100)
  @IsOptional()
  fullName?: string;

  @IsEnum(UserRole)
  @IsOptional()
  role?: UserRole;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;

  @IsUUID()
  @IsOptional()
  storeId?: string;
}
