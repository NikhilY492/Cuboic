import { IsOptional, IsString } from 'class-validator';

/** Fields a user may change on their own account. Never add role or tenant fields. */
export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  image_url?: string;
}
