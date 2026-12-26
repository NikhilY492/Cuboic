import { IsString, IsNumber, IsOptional, Min } from 'class-validator';

export class CreateInventoryItemDto {
  @IsString()
  outletId: string;

  @IsOptional()
  @IsString()
  ingredientId?: string;

  @IsString()
  name: string;

  @IsString()
  unit: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  currentStock?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  costPerUnit?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  reorderLevel?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  leadTimeDays?: number;
}
