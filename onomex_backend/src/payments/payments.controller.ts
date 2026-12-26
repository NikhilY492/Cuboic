import { Controller, Get, Query, UseGuards, Req } from '@nestjs/common';
import { PaymentsService } from './payments.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import {
  resolveEffectiveOutletId,
  resolveTenantRestaurantId,
} from '../common/tenant';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('Staff', 'Owner', 'Admin')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Get()
  findAll(
    @Req() req: any,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('outletId') outletId?: string,
  ) {
    const restaurantId = resolveTenantRestaurantId(req.user);
    const resolvedOutlet = resolveEffectiveOutletId(req.user, outletId);
    return this.paymentsService.findAll(restaurantId, from, to, resolvedOutlet);
  }

  @Get('summary')
  getSummary(@Req() req: any, @Query('outletId') outletId?: string) {
    const restaurantId = resolveTenantRestaurantId(req.user);
    const resolvedOutlet = resolveEffectiveOutletId(req.user, outletId);
    return this.paymentsService.getSummary(restaurantId, resolvedOutlet);
  }
}
