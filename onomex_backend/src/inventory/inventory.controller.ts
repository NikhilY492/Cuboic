import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
  Req,
} from '@nestjs/common';
import { Permission } from '@onomex/shared';
import { InventoryService } from './inventory.service';
import { InventoryForecastService } from './inventory-forecast.service';
import { CreateInventoryItemDto } from './dto/create-inventory-item.dto';
import {
  BulkInventoryUpdateDto,
  UpdateInventoryItemDto,
} from './dto/update-inventory-item.dto';
import { bulkBody } from '../common/pipes/bulk-body.pipe';
import { StockInDto, StockAdjustDto } from './dto/stock-operations.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import {
  assertOutletAccess,
  assertTenantAccess,
  resolveEffectiveOutletId,
  resolveTenantRestaurantId,
} from '../common/tenant';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('Staff', 'Owner', 'Admin')
@Controller('inventory')
export class InventoryController {
  constructor(
    private readonly inventoryService: InventoryService,
    private readonly inventoryForecastService: InventoryForecastService,
  ) {}

  private async assertOutletOwnership(req: any, outletId: string) {
    const outlet = await this.inventoryService.getOutletContext(outletId);
    assertTenantAccess(req.user, outlet.restaurantId);
    assertOutletAccess(req.user, outlet.id);
    return outlet;
  }

  // ── Canonical Restaurant Ingredients ─────────────────────────────────────
  @Get('ingredients')
  findIngredients(
    @Req() req: any,
    @Query('restaurantId') restaurantId?: string,
  ) {
    const resolved = resolveTenantRestaurantId(req.user, restaurantId);
    return this.inventoryService.findIngredients(resolved);
  }

  @Post('ingredients')
  @RequirePermissions(Permission.ManageInventory)
  createIngredient(
    @Req() req: any,
    @Body()
    body: {
      restaurantId?: string;
      name: string;
      unit: string;
      category?: string;
    },
  ) {
    const restaurantId = resolveTenantRestaurantId(req.user, body.restaurantId);
    return this.inventoryService.createIngredient(restaurantId, body);
  }

  // ── AI Depletion & Restock Forecast ──────────────────────────────────────
  @Get('forecast')
  async getForecast(
    @Req() req: any,
    @Query('outletId') outletId: string,
    @Query('historyDays') historyDays?: string,
  ) {
    const resolvedOutlet =
      resolveEffectiveOutletId(req.user, outletId) ?? outletId;
    await this.assertOutletOwnership(req, resolvedOutlet);
    const days = historyDays ? parseInt(historyDays, 10) : 60;
    return this.inventoryForecastService.getForecast(resolvedOutlet, days);
  }

  // ── Items ────────────────────────────────────────────────────────────────
  @Post('items')
  @RequirePermissions(Permission.ManageInventory)
  async create(@Req() req: any, @Body() dto: CreateInventoryItemDto) {
    await this.assertOutletOwnership(req, dto.outletId);
    return this.inventoryService.create(dto);
  }

  @Get('items')
  async findAll(@Req() req: any, @Query('outletId') outletId: string) {
    const resolvedOutlet =
      resolveEffectiveOutletId(req.user, outletId) ?? outletId;
    await this.assertOutletOwnership(req, resolvedOutlet);
    return this.inventoryService.findAll(resolvedOutlet);
  }

  @Get('items/low-stock')
  async findLowStock(@Req() req: any, @Query('outletId') outletId: string) {
    const resolvedOutlet =
      resolveEffectiveOutletId(req.user, outletId) ?? outletId;
    await this.assertOutletOwnership(req, resolvedOutlet);
    return this.inventoryService.findLowStock(resolvedOutlet);
  }

  @Get('items/:id')
  async findOne(@Req() req: any, @Param('id') id: string) {
    const item = await this.inventoryService.findOne(id);
    assertTenantAccess(req.user, item.outlet.restaurantId);
    assertOutletAccess(req.user, item.outletId);
    return item;
  }

  @Patch('items/bulk')
  @RequirePermissions(Permission.ManageInventory)
  async bulkUpdate(
    @Req() req: any,
    @Query('outletId') outletId: string,
    @Body(bulkBody(BulkInventoryUpdateDto)) body: BulkInventoryUpdateDto[],
  ) {
    const resolvedOutlet =
      resolveEffectiveOutletId(req.user, outletId) ?? outletId;
    await this.assertOutletOwnership(req, resolvedOutlet);
    return this.inventoryService.bulkUpdate(resolvedOutlet, body);
  }

  @Patch('items/:id')
  @RequirePermissions(Permission.ManageInventory)
  async update(
    @Req() req: any,
    @Param('id') id: string,
    @Body() body: UpdateInventoryItemDto,
  ) {
    const item = await this.inventoryService.findOne(id);
    assertTenantAccess(req.user, item.outlet.restaurantId);
    assertOutletAccess(req.user, item.outletId);
    return this.inventoryService.update(id, body);
  }

  @Delete('items/:id')
  @RequirePermissions(Permission.ManageInventory)
  async remove(@Req() req: any, @Param('id') id: string) {
    const item = await this.inventoryService.findOne(id);
    assertTenantAccess(req.user, item.outlet.restaurantId);
    assertOutletAccess(req.user, item.outletId);
    return this.inventoryService.remove(id);
  }

  // ── Stock Operations ─────────────────────────────────────────────────────
  @Post('items/:id/stock-in')
  @RequirePermissions(Permission.ManageInventory)
  async stockIn(
    @Req() req: any,
    @Param('id') id: string,
    @Body() dto: StockInDto,
  ) {
    const item = await this.inventoryService.findOne(id);
    assertTenantAccess(req.user, item.outlet.restaurantId);
    assertOutletAccess(req.user, item.outletId);
    return this.inventoryService.stockIn(id, dto);
  }

  @Post('items/:id/adjust')
  @RequirePermissions(Permission.ManageInventory)
  async adjust(
    @Req() req: any,
    @Param('id') id: string,
    @Body() dto: StockAdjustDto,
  ) {
    const item = await this.inventoryService.findOne(id);
    assertTenantAccess(req.user, item.outlet.restaurantId);
    assertOutletAccess(req.user, item.outletId);
    return this.inventoryService.adjust(id, dto);
  }

  // ── Availability Check ───────────────────────────────────────────────────
  @Post('check-availability')
  async checkAvailability(
    @Req() req: any,
    @Body()
    body: {
      outletId: string;
      items: Array<{ itemId: string; quantity: number }>;
    },
  ) {
    await this.assertOutletOwnership(req, body.outletId);
    return this.inventoryService.checkAvailability(body.outletId, body.items);
  }
}
