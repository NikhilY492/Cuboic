import {
  Controller,
  Get,
  Patch,
  Param,
  Query,
  UseGuards,
  Req,
} from '@nestjs/common';
import { PlatformFeesService } from './platform-fees.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { resolveTenantRestaurantId } from '../common/tenant';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('platform-fees')
export class PlatformFeesController {
  constructor(private readonly platformFeesService: PlatformFeesService) {}

  @Get()
  @Roles('Owner', 'Admin')
  findAll(@Req() req: any, @Query('restaurantId') restaurantId?: string) {
    const resolved = resolveTenantRestaurantId(req.user, restaurantId);
    return this.platformFeesService.findAll(resolved);
  }

  @Get('summary')
  @Roles('Owner', 'Admin')
  getSummary(@Req() req: any, @Query('restaurantId') restaurantId?: string) {
    const resolved = resolveTenantRestaurantId(req.user, restaurantId);
    return this.platformFeesService.getSummary(resolved);
  }

  @Patch(':id/pay')
  @Roles('Admin')
  markAsPaid(@Param('id') id: string) {
    return this.platformFeesService.markAsPaid(id);
  }
}
