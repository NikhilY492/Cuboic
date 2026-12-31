import { IsNotEmpty, IsString, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { UpdateMenuItemDto } from './update-menu-item.dto';

export class BulkMenuUpdateDto {
  @IsString()
  @IsNotEmpty()
  id: string;

  @ValidateNested()
  @Type(() => UpdateMenuItemDto)
  data: UpdateMenuItemDto;
}
