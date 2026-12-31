import {
  Controller,
  Get,
  Patch,
  Param,
  Body,
  UseGuards,
  Req,
  NotFoundException,
} from '@nestjs/common';
import { Permission } from '@onomex/shared';
import { SettingsService } from './settings.service';
import { UpdateSettingsDto } from './dto/update-settings.dto';
import { UpdateOutletDto } from './dto/update-outlet.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { assertTenantAccess } from '../common/tenant';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('Staff', 'Owner', 'Admin')
@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get('restaurant/:id')
  getRestaurantSettings(@Req() req: any, @Param('id') id: string) {
    assertTenantAccess(req.user, id);
    return this.settingsService.getRestaurantSettings(id);
  }

  @Patch('restaurant/:id')
  @RequirePermissions(Permission.ManageSettings)
  updateRestaurantSettings(
    @Req() req: any,
    @Param('id') id: string,
    @Body() updateSettingsDto: UpdateSettingsDto,
  ) {
    assertTenantAccess(req.user, id);
    return this.settingsService.updateRestaurantSettings(id, updateSettingsDto);
  }

  @Get('restaurant/:id/outlets')
  getOutlets(@Req() req: any, @Param('id') id: string) {
    assertTenantAccess(req.user, id);
    return this.settingsService.getOutlets(id);
  }

  @Patch('outlet/:id')
  @RequirePermissions(Permission.ManageSettings)
  async updateOutlet(
    @Req() req: any,
    @Param('id') id: string,
    @Body() data: UpdateOutletDto,
  ) {
    const outlet = await this.settingsService.findOutletById(id);
    if (!outlet) throw new NotFoundException('Outlet not found');
    assertTenantAccess(req.user, outlet.restaurantId);
    return this.settingsService.updateOutlet(id, data);
  }
}
