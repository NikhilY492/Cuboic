import {
  IsString,
  IsNotEmpty,
  IsArray,
  ValidateNested,
  IsInt,
  Min,
  IsOptional,
  IsIn,
} from 'class-validator';
import { Type } from 'class-transformer';

class OrderItemDto {
  @IsString()
  @IsNotEmpty()
  itemId: string;

  @IsInt()
  @Min(1)
  quantity: number;
}

export class CreateOrderDto {
  @IsString()
  @IsNotEmpty()
  restaurantId: string;

  @IsString()
  @IsOptional()
  outletId?: string;

  @IsString()
  @IsNotEmpty()
  tableId: string;

  @IsString()
  @IsOptional()
  customerSessionId?: string;

  @IsString()
  @IsOptional()
  customerId?: string;

  @IsString()
  @IsOptional()
  @IsIn(['DineIn', 'Takeaway'])
  orderType?: 'DineIn' | 'Takeaway';

  @IsString()
  @IsOptional()
  notes?: string;

  @IsString()
  @IsOptional()
  @IsIn(['Cash', 'Card', 'UPI', 'Gateway'])
  paymentMethod?: 'Cash' | 'Card' | 'UPI' | 'Gateway';

  /** Ignored for unauthenticated QR guests; honored only for staff POS with SettlePayments */
  @IsString()
  @IsOptional()
  paymentStatus?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items: OrderItemDto[];
}
