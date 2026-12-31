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
  NotFoundException,
} from '@nestjs/common';
import { PaymentMethod } from '@prisma/client';
import { Permission } from '@onomex/shared';
import { OrdersService } from './orders.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { UpdateOrderItemsDto } from './dto/update-order-items.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import {
  assertTenantAccess,
  resolveEffectiveOutletId,
  resolveTenantRestaurantId,
} from '../common/tenant';
import { toGuestOrder } from '../common/guest-order';

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @UseGuards(OptionalJwtAuthGuard)
  @Post()
  create(@Req() req: any, @Body() dto: CreateOrderDto) {
    if (req.user) {
      assertTenantAccess(req.user, dto.restaurantId);
    }
    return this.ordersService.create(dto, req.user?.sub);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Staff', 'Owner', 'Admin', 'Manager')
  @Get('summary')
  getSummary(@Req() req: any, @Query('outletId') outletId?: string) {
    const restaurantId = resolveTenantRestaurantId(req.user);
    const resolvedOutlet = resolveEffectiveOutletId(req.user, outletId);
    return this.ordersService.getSummary(restaurantId, resolvedOutlet);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Staff', 'Owner', 'Admin', 'Manager')
  @Get('unpaid-summary')
  getUnpaidSummary(
    @Req() req: any,
    @Query('customerId') customerId?: string,
    @Query('sessionId') sessionId?: string,
    @Query('phone') phone?: string,
  ) {
    const restaurantId = resolveTenantRestaurantId(req.user);
    return this.ordersService.getUnpaidSummary(
      restaurantId,
      customerId,
      sessionId,
      phone,
    );
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Staff', 'Owner', 'Admin', 'Manager')
  @Get('unpaid-groups')
  getUnpaidGroups(@Req() req: any, @Query('outletId') outletId?: string) {
    const restaurantId = resolveTenantRestaurantId(req.user);
    const resolvedOutlet = resolveEffectiveOutletId(req.user, outletId);
    return this.ordersService.getUnpaidGroups(restaurantId, resolvedOutlet);
  }

  @Get('check-session')
  checkSession(
    @Query('restaurantId') restaurantId: string,
    @Query('tableId') tableId: string,
    @Query('outletId') outletId?: string,
  ) {
    return this.ordersService.checkSession(restaurantId, tableId, outletId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Staff', 'Owner', 'Admin')
  @Patch('session/:id/close')
  async closeSession(@Req() req: any, @Param('id') id: string) {
    const session = await this.ordersService.findSessionById(id);
    if (!session) throw new NotFoundException('Session not found');
    assertTenantAccess(req.user, session.restaurantId);
    return this.ordersService.closeSession(id);
  }

  @UseGuards(OptionalJwtAuthGuard)
  @Get(':id')
  async findOne(@Req() req: any, @Param('id') id: string) {
    const order = await this.ordersService.findOne(id);
    if (order) {
      if (!req.user) return toGuestOrder(order);
      assertTenantAccess(req.user, order.restaurantId);
      return order;
    }
    // Staff may also look up their own orders by short bill number
    if (req.user?.restaurantId) {
      const match = await this.ordersService.findByBillNumber(
        id,
        req.user.restaurantId,
      );
      if (match.found) return match.order;
    }
    throw new NotFoundException('Order not found');
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Staff', 'Owner', 'Admin', 'Manager')
  @Get()
  findAll(
    @Req() req: any,
    @Query('status') status?: string,
    @Query('outletId') outletId?: string,
  ) {
    const restaurantId = resolveTenantRestaurantId(req.user);
    const resolvedOutlet = resolveEffectiveOutletId(req.user, outletId);
    return this.ordersService.findAll(restaurantId, status, resolvedOutlet);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Staff', 'Owner', 'Manager', 'Captain', 'Admin')
  @RequirePermissions(Permission.ModifyOrders)
  @Post('merge')
  async mergeOrders(
    @Body()
    body: { targetOrderId: string; sourceOrderIds: string[]; version?: number },
    @Req() req: any,
  ) {
    const target = await this.ordersService.findOne(body.targetOrderId);
    if (!target) throw new NotFoundException('Order not found');
    assertTenantAccess(req.user, target.restaurantId);
    return this.ordersService.mergeOrders(
      body.targetOrderId,
      body.sourceOrderIds,
      req.user?.sub,
      body.version,
    );
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Staff', 'Owner', 'Admin')
  @Patch(':id/status')
  async updateStatus(
    @Req() req: any,
    @Param('id') id: string,
    @Body() dto: UpdateOrderStatusDto,
  ) {
    const existing = await this.ordersService.findOne(id);
    if (!existing) throw new NotFoundException('Order not found');
    assertTenantAccess(req.user, existing.restaurantId);
    return this.ordersService.updateStatus(id, dto, req.user.sub);
  }

  /** Guests who hold the order id may move their own order, as with cancel. */
  @UseGuards(OptionalJwtAuthGuard)
  @Patch(':id/table')
  async updateTable(
    @Req() req: any,
    @Param('id') id: string,
    @Body('tableId') tableId: string,
  ) {
    const existing = await this.ordersService.findOne(id);
    if (!existing) throw new NotFoundException('Order not found');
    if (req.user) {
      assertTenantAccess(req.user, existing.restaurantId);
      return this.ordersService.updateTable(id, tableId);
    }
    return toGuestOrder(
      await this.ordersService.updateTable(id, tableId, true),
    );
  }

  @UseGuards(OptionalJwtAuthGuard)
  @Patch(':id/cancel')
  async cancelOrder(
    @Param('id') id: string,
    @Body('version') version: number | undefined,
    @Req() req: any,
  ) {
    const existing = await this.ordersService.findOne(id);
    if (!existing) throw new NotFoundException('Order not found');
    if (req.user) {
      assertTenantAccess(req.user, existing.restaurantId);
    }
    const cancelled = await this.ordersService.cancelOrder(
      id,
      req.user?.sub,
      version,
    );
    return req.user ? cancelled : toGuestOrder(cancelled);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Staff', 'Owner', 'Admin')
  @RequirePermissions(Permission.ModifyOrders)
  @Patch(':id/items')
  async updateItems(
    @Param('id') id: string,
    @Body() dto: UpdateOrderItemsDto,
    @Req() req: any,
  ) {
    const existing = await this.ordersService.findOne(id);
    if (!existing) throw new NotFoundException('Order not found');
    assertTenantAccess(req.user, existing.restaurantId);
    return this.ordersService.updateItems(
      id,
      dto.items,
      req.user.sub,
      dto.notes,
      dto.version,
    );
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Staff', 'Owner', 'Admin', 'Manager')
  @Patch(':id/confirm')
  async confirmDelivery(@Req() req: any, @Param('id') id: string) {
    const existing = await this.ordersService.findOne(id);
    if (!existing) throw new NotFoundException('Order not found');
    assertTenantAccess(req.user, existing.restaurantId);
    return this.ordersService.confirmDelivery(id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Staff', 'Owner', 'Waiter', 'Admin')
  @Patch(':id/deliver-items')
  async deliverItems(
    @Req() req: any,
    @Param('id') id: string,
    @Body('itemIds') itemIds: string[],
  ) {
    const existing = await this.ordersService.findOne(id);
    if (!existing) throw new NotFoundException('Order not found');
    assertTenantAccess(req.user, existing.restaurantId);
    return this.ordersService.markItemsDelivered(id, itemIds);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Staff', 'Owner', 'Admin')
  @RequirePermissions(Permission.SettlePayments)
  @Patch(':id/pay')
  async markAsPaid(
    @Param('id') id: string,
    @Body('method') method: PaymentMethod | undefined,
    @Body('transactionId') transactionId: string | undefined,
    @Req() req: any,
  ) {
    const existing = await this.ordersService.findOne(id);
    if (!existing) throw new NotFoundException('Order not found');
    assertTenantAccess(req.user, existing.restaurantId);
    return this.ordersService.markAsPaid(
      id,
      req.user.sub,
      method,
      transactionId,
    );
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Staff', 'Owner', 'Admin', 'Manager')
  @RequirePermissions(Permission.SettlePayments)
  @Patch('mark-paid-bulk')
  markPaidBulk(
    @Body('orderIds') orderIds: string[],
    @Body('method') method: PaymentMethod | undefined,
    @Req() req: any,
  ) {
    const restaurantId = resolveTenantRestaurantId(req.user);
    return this.ordersService.markPaidBulk(
      restaurantId,
      orderIds,
      req.user.sub,
      method,
    );
  }
}
