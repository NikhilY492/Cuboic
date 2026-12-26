import { Controller, Get, Query, UseGuards, Req } from '@nestjs/common';
import { Permission } from '@onomex/shared';
import { AuditService } from './audit.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { resolveTenantRestaurantId } from '../common/tenant';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('Owner', 'Admin', 'Manager', 'Staff')
@RequirePermissions(Permission.ViewAudits)
@Controller('audit')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  async findAll(@Req() req: any, @Query('restaurantId') restaurantId?: string) {
    const resolved = resolveTenantRestaurantId(req.user, restaurantId);
    return this.auditService.findAll(resolved);
  }
}
