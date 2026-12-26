import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  Query,
  UseGuards,
  Req,
} from '@nestjs/common';
import { Permission } from '@onomex/shared';
import { DeliveriesService } from './deliveries.service';
import { CreateDeliveryDto } from './dto/create-delivery.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import {
  assertTenantAccess,
  resolveEffectiveOutletId,
  resolveTenantRestaurantId,
} from '../common/tenant';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('Staff', 'Owner', 'Admin')
@Controller('deliveries')
export class DeliveriesController {
  constructor(private readonly deliveriesService: DeliveriesService) {}

  @Post()
  @RequirePermissions(Permission.DispatchRobots)
  create(@Req() req: any, @Body() dto: CreateDeliveryDto) {
    const restaurantId = resolveTenantRestaurantId(req.user, dto.restaurantId);
    const outletId = resolveEffectiveOutletId(req.user, dto.outletId);
    return this.deliveriesService.create({ ...dto, restaurantId, outletId });
  }

  @Get('active')
  findActive(
    @Req() req: any,
    @Query('restaurantId') restaurantId?: string,
    @Query('outletId') outletId?: string,
  ) {
    const resolved = resolveTenantRestaurantId(req.user, restaurantId);
    const resolvedOutlet = resolveEffectiveOutletId(req.user, outletId);
    return this.deliveriesService.findActive(resolved, resolvedOutlet);
  }

  @Get()
  findAll(
    @Req() req: any,
    @Query('restaurantId') restaurantId?: string,
    @Query('outletId') outletId?: string,
  ) {
    const resolved = resolveTenantRestaurantId(req.user, restaurantId);
    const resolvedOutlet = resolveEffectiveOutletId(req.user, outletId);
    return this.deliveriesService.findAll(resolved, resolvedOutlet);
  }

  @Patch(':id/stops/:index/confirm')
  @RequirePermissions(Permission.DispatchRobots)
  async confirmStop(
    @Req() req: any,
    @Param('id') id: string,
    @Param('index') index: string,
  ) {
    const delivery = await this.deliveriesService.findById(id);
    assertTenantAccess(req.user, delivery.restaurantId);
    return this.deliveriesService.confirmStop(id, parseInt(index, 10));
  }

  @Patch(':id/complete-return')
  @RequirePermissions(Permission.DispatchRobots)
  async completeReturn(@Req() req: any, @Param('id') id: string) {
    const delivery = await this.deliveriesService.findById(id);
    assertTenantAccess(req.user, delivery.restaurantId);
    return this.deliveriesService.completeReturn(id);
  }

  @Patch(':id/cancel')
  @RequirePermissions(Permission.DispatchRobots)
  async cancel(
    @Req() req: any,
    @Param('id') id: string,
    @Body('reason') reason?: string,
  ) {
    const delivery = await this.deliveriesService.findById(id);
    assertTenantAccess(req.user, delivery.restaurantId);
    return this.deliveriesService.cancel(id, reason);
  }
}
