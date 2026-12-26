import {
  Controller,
  Post,
  Get,
  Body,
  Query,
  UseGuards,
  Req,
} from '@nestjs/common';
import { CustomersService } from './customers.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { resolveTenantRestaurantId } from '../common/tenant';

@Controller('customers')
export class CustomersController {
  constructor(private readonly customersService: CustomersService) {}

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Staff', 'Owner', 'Admin')
  @Get()
  findAll(@Req() req: any, @Query('restaurantId') restaurantId?: string) {
    const resolved = resolveTenantRestaurantId(req.user, restaurantId);
    return this.customersService.findAll(resolved);
  }

  @Get('lookup')
  findByPhone(
    @Query('phone') phone: string,
    @Query('restaurantId') restaurantId?: string,
  ) {
    return this.customersService.findByPhone(phone, restaurantId);
  }

  @Post('register')
  register(
    @Body() body: { phone: string; name: string; restaurantId?: string },
  ) {
    return this.customersService.register(
      body.phone,
      body.name,
      body.restaurantId,
    );
  }
}
