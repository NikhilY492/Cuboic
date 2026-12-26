import {
  IsString,
  IsOptional,
  IsArray,
  ValidateNested,
  IsNumber,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class RecipeIngredientDto {
  @IsOptional()
  @IsString()
  ingredientId?: string;

  /** Legacy compatibility field; auto-resolves to canonical Ingredient */
  @IsOptional()
  @IsString()
  inventoryItemId?: string;

  @IsNumber()
  @Min(0.001)
  quantity: number;
}

export class UpsertRecipeDto {
  @IsString()
  menuItemId: string;

  @IsOptional()
  @IsString()
  instructions?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RecipeIngredientDto)
  ingredients: RecipeIngredientDto[];
}
