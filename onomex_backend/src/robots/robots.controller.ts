import {
  Controller,
  Get,
  Patch,
  Param,
  Query,
  UseGuards,
  Req,
} from '@nestjs/common';
import { Permission } from '@onomex/shared';
import { RobotsService } from './robots.service';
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
@Controller('robots')
export class RobotsController {
  constructor(private readonly robotsService: RobotsService) {}

  @Get()
  async findAll(
    @Req() req: any,
    @Query('restaurantId') restaurantId?: string,
    @Query('outletId') outletId?: string,
  ) {
    const resolved = resolveTenantRestaurantId(req.user, restaurantId);
    const resolvedOutlet = resolveEffectiveOutletId(req.user, outletId);
    const robots = await this.robotsService.findAll(resolved, resolvedOutlet);
    return robots.map((robot) => this.robotsService.sanitize(robot));
  }

  @Get(':id')
  async findOne(@Req() req: any, @Param('id') id: string) {
    const robot = await this.robotsService.findOne(id);
    assertTenantAccess(req.user, robot.restaurantId);
    return this.robotsService.sanitize(robot);
  }

  @Patch(':id/complete-return')
  @RequirePermissions(Permission.DispatchRobots)
  async completeReturn(@Req() req: any, @Param('id') id: string) {
    const robot = await this.robotsService.findOne(id);
    assertTenantAccess(req.user, robot.restaurantId);
    return this.robotsService.sanitize(
      await this.robotsService.completeReturn(id),
    );
  }
}
