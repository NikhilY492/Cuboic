import {
  Controller,
  Post,
  Patch,
  Body,
  Param,
  UseGuards,
  Req,
} from '@nestjs/common';
import { Permission } from '@onomex/shared';
import { TablesService } from './tables.service';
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
@Controller('tables')
export class TablesController {
  constructor(private readonly tablesService: TablesService) {}

  @Post()
  @RequirePermissions(Permission.ManageSettings)
  create(
    @Req() req: any,
    @Body()
    body: { restaurantId?: string; outletId?: string; table_number: string },
  ) {
    const restaurantId = resolveTenantRestaurantId(req.user, body.restaurantId);
    const outletId = resolveEffectiveOutletId(req.user, body.outletId);
    return this.tablesService.create(restaurantId, body.table_number, outletId);
  }

  @Patch(':id')
  @RequirePermissions(Permission.ManageSettings)
  async update(
    @Req() req: any,
    @Param('id') id: string,
    @Body() body: { is_active: boolean },
  ) {
    const table = await this.tablesService.findById(id);
    assertTenantAccess(req.user, table.restaurantId);
    return this.tablesService.updateStatus(id, body.is_active);
  }
}
