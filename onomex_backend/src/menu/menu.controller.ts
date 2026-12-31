import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Body,
  Param,
  Query,
  Req,
  UseGuards,
  UseInterceptors,
  Inject,
} from '@nestjs/common';
import { CacheInterceptor, CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { Permission } from '@onomex/shared';
import { MenuService } from './menu.service';
import { QueryMenuDto } from './dto/query-menu.dto';
import { CreateMenuItemDto } from './dto/create-menu-item.dto';
import { UpdateMenuItemDto } from './dto/update-menu-item.dto';
import { BulkMenuUpdateDto } from './dto/bulk-menu-update.dto';
import { bulkBody } from '../common/pipes/bulk-body.pipe';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import {
  assertTenantAccess,
  resolveEffectiveOutletId,
  resolveTenantRestaurantId,
} from '../common/tenant';

@Controller('menu')
export class MenuController {
  constructor(
    private readonly menuService: MenuService,
    @Inject(CACHE_MANAGER) private cacheManager: Cache,
  ) {}

  private async clearCache() {
    if ((this.cacheManager as any).clear) {
      await (this.cacheManager as any).clear();
    } else if ((this.cacheManager as any).reset) {
      await (this.cacheManager as any).reset();
    }
  }

  @UseInterceptors(CacheInterceptor)
  @Get()
  getMenu(@Query() query: QueryMenuDto) {
    return this.menuService.getMenu(
      query.restaurantId,
      query.tableId,
      query.categoryId,
      query.outletId,
    );
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Staff', 'Owner', 'Admin')
  @UseInterceptors(CacheInterceptor)
  @Get('admin')
  getAdminMenu(
    @Req() req: any,
    @Query('restaurantId') restaurantId?: string,
    @Query('outletId') outletId?: string,
  ) {
    const resolved = resolveTenantRestaurantId(req.user, restaurantId);
    const resolvedOutlet = resolveEffectiveOutletId(req.user, outletId);
    return this.menuService.getAllForAdmin(resolved, resolvedOutlet);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Staff', 'Owner', 'Admin')
  @RequirePermissions(Permission.ManageMenu)
  @Post()
  async createItem(@Req() req: any, @Body() dto: CreateMenuItemDto) {
    const restaurantId = resolveTenantRestaurantId(req.user, dto.restaurantId);
    const item = await this.menuService.createItem({ ...dto, restaurantId });
    await this.clearCache();
    return item;
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Staff', 'Owner', 'Admin')
  @RequirePermissions(Permission.ManageMenu)
  @Put(':id')
  async updateItem(
    @Req() req: any,
    @Param('id') id: string,
    @Body() dto: UpdateMenuItemDto,
  ) {
    const existing = await this.menuService.findOne(id);
    assertTenantAccess(req.user, existing.restaurantId);
    const item = await this.menuService.updateItem(id, dto);
    await this.clearCache();
    return item;
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Staff', 'Owner', 'Admin')
  @RequirePermissions(Permission.ManageMenu)
  @Patch(':id/outlet-override')
  async upsertOutletOverride(
    @Req() req: any,
    @Param('id') id: string,
    @Body()
    body: {
      outletId?: string;
      price?: number | null;
      isAvailable?: boolean | null;
    },
  ) {
    const existing = await this.menuService.findOne(id);
    assertTenantAccess(req.user, existing.restaurantId);
    const outletId = resolveEffectiveOutletId(req.user, body.outletId);
    if (!outletId) {
      throw new Error('outletId is required for outlet override');
    }
    const result = await this.menuService.upsertOutletOverride(id, outletId, {
      price: body.price,
      isAvailable: body.isAvailable,
    });
    await this.clearCache();
    return result;
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Staff', 'Owner', 'Admin')
  @RequirePermissions(Permission.ManageMenu)
  @Patch('bulk')
  async bulkUpdate(
    @Req() req: any,
    @Query('restaurantId') restaurantId: string,
    @Body(bulkBody(BulkMenuUpdateDto)) body: BulkMenuUpdateDto[],
  ) {
    const resolved = resolveTenantRestaurantId(req.user, restaurantId);
    const items = await this.menuService.bulkUpdate(resolved, body);
    await this.clearCache();
    return items;
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Owner', 'Manager', 'Captain', 'Admin', 'Staff')
  @RequirePermissions(Permission.ManageMenu)
  @Patch(':id/toggle')
  async toggleAvailability(
    @Param('id') id: string,
    @Body('is_available') is_available: boolean,
    @Body('outletId') outletId: string | undefined,
    @Req() req: any,
  ) {
    const existing = await this.menuService.findOne(id);
    assertTenantAccess(req.user, existing.restaurantId);
    const resolvedOutlet = resolveEffectiveOutletId(req.user, outletId);
    const item = await this.menuService.toggleAvailability(
      id,
      is_available,
      req.user.sub,
      resolvedOutlet,
    );
    await this.clearCache();
    return item;
  }
}
