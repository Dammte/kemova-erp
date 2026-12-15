import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsOptional,
  IsString,
  Length,
  MaxLength,
} from 'class-validator';
import { asName } from '../../common/text-format';

/** «Mi cuenta»: what any user may change about themselves. */
export class UpdateProfileDto {
  @IsOptional()
  @Transform(asName)
  @IsString()
  @Length(3, 100)
  fullName?: string;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(100)
  email?: string;

  /** Needed only to change the email, which is also the login. */
  @IsOptional()
  @IsString()
  @MaxLength(256)
  currentPassword?: string;
}
