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
import { OutletsService } from './outlets.service';
import { CreateOutletDto } from './dto/create-outlet.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { assertTenantAccess, resolveTenantRestaurantId } from '../common/tenant';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('Staff', 'Owner', 'Admin')
@Controller('outlets')
export class OutletsController {
  constructor(private readonly outletsService: OutletsService) {}

  @Post()
  @RequirePermissions(Permission.ManageSettings)
  create(@Req() req: any, @Body() dto: CreateOutletDto) {
    const restaurantId = resolveTenantRestaurantId(req.user, dto.restaurantId);
    return this.outletsService.create({ ...dto, restaurantId });
  }

  @Get()
  findAll(@Req() req: any, @Query('restaurantId') restaurantId?: string) {
    const resolved = resolveTenantRestaurantId(req.user, restaurantId);
    return this.outletsService.findAll(resolved);
  }

  @Get(':id')
  async findOne(@Req() req: any, @Param('id') id: string) {
    const outlet = await this.outletsService.findOne(id);
    assertTenantAccess(req.user, outlet.restaurantId);
    return outlet;
  }

  @Patch(':id')
  @RequirePermissions(Permission.ManageSettings)
  async update(
    @Req() req: any,
    @Param('id') id: string,
    @Body() body: Partial<CreateOutletDto>,
  ) {
    const outlet = await this.outletsService.findOne(id);
    assertTenantAccess(req.user, outlet.restaurantId);
    return this.outletsService.update(id, body);
  }
}
