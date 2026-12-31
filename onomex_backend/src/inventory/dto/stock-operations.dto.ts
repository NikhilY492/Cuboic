import {
  IsNumber,
  IsString,
  IsOptional,
  Min,
  IsIn,
  ValidateIf,
} from 'class-validator';

export class StockInDto {
  @IsNumber()
  @Min(0.001)
  quantity: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  costPerUnit?: number;

  @IsOptional()
  @IsString()
  referenceId?: string; // supplier ref

  @IsOptional()
  @IsString()
  notes?: string;
}

export class StockAdjustDto {
  @IsIn(['Wastage', 'Spoilage', 'Correction'])
  type: 'Wastage' | 'Spoilage' | 'Correction';

  /** Amount to remove from stock */
  @ValidateIf((dto) => dto.countedStock === undefined)
  @IsNumber()
  @Min(0.001)
  quantity?: number;

  /** Actual stock found in a physical count; may be higher or lower than recorded */
  @IsOptional()
  @IsNumber()
  @Min(0)
  countedStock?: number;

  @IsOptional()
  @IsString()
  notes?: string;
}
