import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
  ConflictException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../events/events.gateway';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { OrderStatus, OrderType, PaymentMethod, Prisma } from '@prisma/client';
import { Permission, SocketEvents } from '@onomex/shared';
import { InventoryConsumptionService } from '../inventory/inventory-consumption.service';
import { AuditService } from '../audit/audit.service';
import { UsersService } from '../users/users.service';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { resolveEffectivePermissions } from '../common/tenant';
import { businessDayRange } from '../common/day-range';

const PRE_PREP_STATUSES: OrderStatus[] = ['Pending', 'Confirmed'];
// Paid and Refunded orders are financial records and must never be purged
const NO_MONEY_TAKEN: Prisma.OrderWhereInput = {
  OR: [
    { payment: { is: null } },
    { payment: { is: { status: { in: ['Pending', 'Failed'] } } } },
  ],
};
// How far an order has progressed; statuses may move sideways or forward only
const STATUS_RANK: Record<string, number> = {
  Pending: 0,
  Confirmed: 1,
  Preparing: 2,
  Ready: 3,
  Assigned: 3,
  Delivered: 4,
};
const ORDER_INCLUDE = {
  orderItems: true,
  table: true,
  payment: true,
  customer: true,
} satisfies Prisma.OrderInclude;
const TAKEAWAY_TABLE = 'Takeaway';
const FEE_THRESHOLD = 100;
const FEE_AMOUNT = 5;

const isNotFound = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025';

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private prisma: PrismaService,
    private readonly eventsGateway: EventsGateway,
    private readonly inventoryConsumptionService: InventoryConsumptionService,
    private readonly auditService: AuditService,
    private readonly usersService: UsersService,
    private eventEmitter: EventEmitter2,
  ) {}

  private serializeOrder(order: any) {
    if (!order) return order;
    const rawItems = order.orderItems ?? order.items ?? [];
    const items = Array.isArray(rawItems)
      ? rawItems.map((oi: any) => ({
          id: oi.id,
          itemId: oi.menuItemId ?? oi.itemId,
          menuItemId: oi.menuItemId ?? oi.itemId,
          name: oi.name,
          unitPrice: oi.unitPrice,
          quantity: oi.quantity,
          isDelivered: Boolean(oi.isDelivered),
        }))
      : [];
    return {
      ...order,
      items,
      orderItems: items,
    };
  }

  private async checkVersion(id: string, incomingVersion?: number) {
    const existing = await this.prisma.order.findUnique({
      where: { id },
      include: { orderItems: true, payment: true },
    });
    if (!existing) throw new NotFoundException('Order not found');
    if (incomingVersion !== undefined && incomingVersion < existing.version) {
      throw this.staleVersion(existing);
    }
    return existing;
  }

  private staleVersion(known: { version: number; updatedAt?: Date }) {
    return new ConflictException({
      error: 'STALE_VERSION',
      message:
        'This order was changed by someone else. Refresh it and try again.',
      currentVersion: known.version,
      updatedAt: known.updatedAt,
      updatedBy: 'Another user',
    });
  }

  /** Writes only if the order is still at the version the caller read. */
  private async updateAtVersion(
    tx: Prisma.TransactionClient,
    known: { id: string; version: number; updatedAt?: Date },
    data: Prisma.OrderUncheckedUpdateInput,
  ) {
    try {
      return await tx.order.update({
        where: { id: known.id, version: known.version },
        data: { ...data, version: { increment: 1 } },
        include: ORDER_INCLUDE,
      });
    } catch (err) {
      if (isNotFound(err)) throw this.staleVersion(known);
      throw err;
    }
  }

  private async findUsableTable(restaurantId: string, tableId?: string) {
    const table = tableId
      ? await this.prisma.table.findFirst({
          where: { id: tableId, restaurantId, is_active: true },
        })
      : null;
    if (!table) throw new BadRequestException('Table not found or inactive');
    return table;
  }

  /** Orders need a table row, so takeaway orders share one per restaurant. */
  private async getTakeawayTable(restaurantId: string) {
    return (
      (await this.prisma.table.findFirst({
        where: {
          restaurantId,
          table_number: { equals: TAKEAWAY_TABLE, mode: 'insensitive' },
        },
      })) ??
      (await this.prisma.table.create({
        data: { restaurantId, table_number: TAKEAWAY_TABLE },
      }))
    );
  }

  /** Prices items for an outlet; dishes in `alreadyOrdered` may have sold out since. */
  private async priceItems(
    restaurantId: string,
    outletId: string | null,
    items: Array<{ itemId: string; quantity: number }>,
    alreadyOrdered: Set<string> = new Set(),
  ) {
    const quantities = new Map<string, number>();
    for (const { itemId, quantity } of items) {
      quantities.set(itemId, (quantities.get(itemId) ?? 0) + quantity);
    }
    const docs = await this.prisma.menuItem.findMany({
      where: { id: { in: [...quantities.keys()] }, restaurantId },
      include: outletId
        ? { outletOverrides: { where: { outletId } } }
        : undefined,
    });
    if (docs.length !== quantities.size) {
      throw new BadRequestException('One or more menu items not found');
    }

    return [...quantities].map(([menuItemId, quantity]) => {
      const doc: any = docs.find((d) => d.id === menuItemId)!;
      const override = doc.outletOverrides?.[0];
      const available = override?.isAvailable ?? doc.is_available;
      if (!available && !alreadyOrdered.has(menuItemId)) {
        throw new BadRequestException(
          `Menu item "${doc.name}" is currently unavailable`,
        );
      }
      return {
        menuItemId: doc.id as string,
        name: doc.name as string,
        unitPrice: (override?.price ?? doc.price) as number,
        quantity,
      };
    });
  }

  private async getTaxRatePercent(restaurantId: string): Promise<number> {
    const settings = await this.prisma.restaurantSettings.findUnique({
      where: { restaurantId },
    });
    const paySettings =
      (settings?.paymentSettings as Record<string, any>) ?? {};
    const ordSettings = (settings?.orderSettings as Record<string, any>) ?? {};
    const candidate =
      paySettings.taxRate ??
      paySettings.gstRate ??
      ordSettings.taxRate ??
      ordSettings.gstRate ??
      0;
    const rate = Number(candidate);
    return Number.isFinite(rate) && rate >= 0 ? rate : 0;
  }

  private computeTotals(
    items: Array<{ unitPrice: number; quantity: number }>,
    taxRatePercent: number,
  ) {
    const subtotal = parseFloat(
      items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0).toFixed(2),
    );
    const tax = parseFloat(((subtotal * taxRatePercent) / 100).toFixed(2));
    const total = parseFloat((subtotal + tax).toFixed(2));
    return { subtotal, tax, total };
  }

  private async resolveOutletId(
    restaurantId: string,
    requestedOutletId?: string | null,
    tableOutletId?: string | null,
  ): Promise<string | null> {
    if (requestedOutletId) {
      const outlet = await this.prisma.outlet.findFirst({
        where: { id: requestedOutletId, restaurantId },
        select: { id: true },
      });
      if (!outlet) throw new BadRequestException('Outlet not found');
      return outlet.id;
    }
    if (tableOutletId) return tableOutletId;
    const defaultOutlet = await this.prisma.outlet.findFirst({
      where: { restaurantId, is_active: true },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    return defaultOutlet?.id ?? null;
  }

  private async syncPlatformFeeTx(
    tx: Prisma.TransactionClient,
    restaurantId: string,
    outletId: string | null,
    orderId: string,
    total: number,
  ) {
    const existingFee = await tx.platformFee.findUnique({
      where: { orderId },
    });

    if (total > FEE_THRESHOLD) {
      if (existingFee) {
        await tx.platformFee.update({
          where: { orderId },
          data: { isVoided: false, amount: FEE_AMOUNT },
        });
      } else {
        await tx.platformFee.create({
          data: {
            restaurantId,
            outletId,
            orderId,
            amount: FEE_AMOUNT,
          },
        });
      }
    } else if (existingFee) {
      await tx.platformFee.update({
        where: { orderId },
        data: { isVoided: true },
      });
    }
  }

  private async hasPermission(
    userId: string,
    permission: Permission,
  ): Promise<boolean> {
    const user = await this.usersService.findById(userId);
    if (!user) return false;
    const perms = resolveEffectivePermissions(user as any);
    return perms.includes(permission);
  }

  async checkSession(restaurantId: string, tableId: string, outletId?: string) {
    const table = await this.findUsableTable(restaurantId, tableId);
    return this.getOrCreateSession(
      restaurantId,
      table.id,
      table.outletId ??
        (await this.resolveOutletId(restaurantId, outletId, null)),
    );
  }

  async getOrCreateSession(
    restaurantId: string,
    tableId: string,
    outletId?: string | null,
    tx?: Prisma.TransactionClient,
  ) {
    const db = tx ?? this.prisma;
    let session = await db.tableSession.findFirst({
      where: {
        restaurantId,
        tableId,
        status: 'Active',
      },
      orderBy: { createdAt: 'desc' },
    });

    const now = new Date();

    if (session) {
      const lastActivity = new Date(session.lastActivityAt);
      const diffMins = (now.getTime() - lastActivity.getTime()) / (1000 * 60);

      if (diffMins > 90) {
        this.logger.log(
          `Session ${session.id} expired due to inactivity (${diffMins.toFixed(1)} mins)`,
        );
        await db.tableSession.update({
          where: { id: session.id },
          data: { status: 'Expired' },
        });
        session = null;
      }
    }

    if (!session) {
      session = await db.tableSession.create({
        data: {
          restaurantId,
          outletId: outletId ?? null,
          tableId,
          status: 'Active',
          lastActivityAt: now,
        },
      });
    } else {
      await db.tableSession.update({
        where: { id: session.id },
        data: { lastActivityAt: now },
      });
    }

    return session;
  }

  findSessionById(sessionId: string) {
    return this.prisma.tableSession.findUnique({ where: { id: sessionId } });
  }

  async closeSession(sessionId: string) {
    return this.prisma.tableSession.update({
      where: { id: sessionId },
      data: {
        status: 'Closed',
        closedAt: new Date(),
      },
    });
  }

  private async tryAutoCloseSession(sessionId?: string | null) {
    if (!sessionId) return;
    const activeOrdersCount = await this.prisma.order.count({
      where: {
        sessionId,
        status: { not: 'Cancelled' },
      },
    });
    if (activeOrdersCount === 0) return;

    const incompleteCount = await this.prisma.order.count({
      where: {
        sessionId,
        status: { not: 'Cancelled' },
        OR: [
          { status: { not: 'Delivered' } },
          { payment: { is: { status: { not: 'Paid' } } } },
        ],
      },
    });

    if (incompleteCount === 0) {
      await this.closeSession(sessionId);
      this.logger.log(
        `Session ${sessionId} closed (all orders Delivered and Paid).`,
      );
    }
  }

  async create(dto: CreateOrderDto, actorUserId?: string) {
    if (!dto.items || dto.items.length === 0) {
      throw new BadRequestException('Order must contain at least one item');
    }

    const orderType: OrderType =
      dto.orderType === 'Takeaway' ? 'Takeaway' : 'DineIn';
    const table =
      orderType === 'Takeaway'
        ? await this.getTakeawayTable(dto.restaurantId)
        : await this.findUsableTable(dto.restaurantId, dto.tableId);
    const resolvedOutletId = await this.resolveOutletId(
      dto.restaurantId,
      dto.outletId,
      table.outletId,
    );

    const orderItems = await this.priceItems(
      dto.restaurantId,
      resolvedOutletId,
      dto.items,
    );

    const taxRate = await this.getTaxRatePercent(dto.restaurantId);
    const { subtotal, tax, total } = this.computeTotals(orderItems, taxRate);

    // ADR 0002: Only staff with SettlePayments may mark an order Paid at creation
    let initialPaymentStatus: 'Pending' | 'Paid' = 'Pending';
    if (dto.paymentStatus === 'Paid') {
      if (!actorUserId) {
        throw new ForbiddenException(
          'Unauthenticated clients cannot mark orders as Paid',
        );
      }
      const canSettle = await this.hasPermission(
        actorUserId,
        Permission.SettlePayments,
      );
      if (!canSettle) {
        throw new ForbiddenException(
          'You do not have permission to mark orders as Paid',
        );
      }
      initialPaymentStatus = 'Paid';
    }

    const paymentMethod: PaymentMethod =
      (dto.paymentMethod as PaymentMethod) ?? 'Cash';

    const order = await this.prisma.$transaction(async (tx) => {
      const session =
        orderType === 'Takeaway'
          ? null
          : await this.getOrCreateSession(
              dto.restaurantId,
              table.id,
              resolvedOutletId,
              tx,
            );

      const createdOrder = await tx.order.create({
        data: {
          restaurantId: dto.restaurantId,
          outletId: resolvedOutletId,
          tableId: table.id,
          sessionId: session?.id ?? null,
          customerId: dto.customerId ?? null,
          customer_session_id: dto.customerSessionId ?? null,
          orderType,
          notes: dto.notes,
          subtotal,
          tax,
          total,
          orderItems: {
            create: orderItems,
          },
          payment: {
            create: {
              amount: total,
              method: paymentMethod,
              status: initialPaymentStatus,
              transaction_id: `txn_${Date.now()}`,
            },
          },
        },
        include: {
          orderItems: true,
          payment: true,
          customer: true,
          table: true,
          restaurant: true,
        },
      });

      await this.syncPlatformFeeTx(
        tx,
        dto.restaurantId,
        resolvedOutletId,
        createdOrder.id,
        total,
      );

      if (resolvedOutletId) {
        await this.inventoryConsumptionService.reserveOrderInventory(
          createdOrder.id,
          tx,
        );
      }

      return createdOrder;
    });

    const serialized = this.serializeOrder(order);
    this.eventsGateway.emitToRestaurant(
      dto.restaurantId,
      SocketEvents.OrderNew,
      serialized,
      resolvedOutletId,
    );
    this.eventEmitter.emit('order.created', serialized);

    if (initialPaymentStatus === 'Paid') {
      this.eventsGateway.emitToRestaurant(
        dto.restaurantId,
        SocketEvents.OrderPrintReceipt,
        serialized,
        resolvedOutletId,
      );
      this.eventEmitter.emit('order.settled', serialized);
    }

    return serialized;
  }

  async findOne(id: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: {
        orderItems: true,
        table: true,
        payment: true,
        customer: true,
        restaurant: true,
      },
    });
    return this.serializeOrder(order);
  }

  /**
   * Resolves an order by full ID or printed short bill number suffix
   * strictly within the caller's restaurant (and optional outlet).
   */
  async findByBillNumber(
    billNumber: string,
    restaurantId: string,
    outletId?: string | null,
  ): Promise<
    | { found: true; order: any }
    | { found: false; ambiguous?: boolean; reason: string }
  > {
    const clean = (billNumber ?? '').trim().replace(/^#+/, '').trim();
    if (!clean) {
      return { found: false, reason: 'Bill number is required' };
    }

    const scopeWhere: Prisma.OrderWhereInput = {
      restaurantId,
      ...(outletId ? { OR: [{ outletId }, { outletId: null }] } : {}),
    };
    const include = {
      orderItems: true,
      table: true,
      payment: true,
      customer: true,
    };

    const direct = await this.prisma.order.findFirst({
      where: { ...scopeWhere, id: clean },
      include,
    });
    if (direct) {
      return { found: true, order: this.serializeOrder(direct) };
    }

    const candidates = await this.prisma.order.findMany({
      where: {
        ...scopeWhere,
        id: { endsWith: clean, mode: 'insensitive' },
      },
      include,
      orderBy: { createdAt: 'desc' },
      take: 5,
    });

    if (candidates.length === 0) {
      return {
        found: false,
        reason: `No order found matching bill number "${clean}"`,
      };
    }

    const activeCandidates = candidates.filter(
      (o) => o.status !== 'Cancelled' && o.status !== 'Delivered',
    );
    if (activeCandidates.length > 1) {
      return {
        found: false,
        ambiguous: true,
        reason: `Multiple active orders match "${clean}". Please enter more digits.`,
      };
    }

    const chosen = activeCandidates[0] ?? candidates[0];
    return { found: true, order: this.serializeOrder(chosen) };
  }

  async findAll(restaurantId: string, status?: string, outletId?: string) {
    const orders = await this.prisma.order.findMany({
      where: {
        restaurantId,
        ...(outletId ? { outletId } : {}),
        ...(status ? { status: status as OrderStatus } : {}),
      },
      include: { orderItems: true, table: true, payment: true, customer: true },
      orderBy: { createdAt: 'desc' },
    });
    return orders.map((o) => this.serializeOrder(o));
  }

  async getSummary(restaurantId: string, outletId?: string) {
    const { start, end } = await businessDayRange(
      this.prisma,
      restaurantId,
      outletId,
    );

    const todayOrders = await this.prisma.order.findMany({
      where: {
        restaurantId,
        ...(outletId ? { outletId } : {}),
        createdAt: { gte: start, lt: end },
      },
      select: { status: true },
    });

    return todayOrders.reduce(
      (acc, order) => {
        if (order.status === 'Pending') acc.pending++;
        if (order.status === 'Confirmed' || order.status === 'Preparing') {
          acc.preparing++;
        }
        if (order.status === 'Delivered') acc.completed++;
        return acc;
      },
      { pending: 0, preparing: 0, completed: 0 },
    );
  }

  async updateStatus(id: string, dto: UpdateOrderStatusDto, userId?: string) {
    const nextStatus = dto.status as OrderStatus;
    // These two have extra bookkeeping of their own
    if (nextStatus === 'Cancelled') {
      return this.cancelOrder(id, userId, dto.version);
    }
    if (nextStatus === 'Delivered') {
      return this.confirmDelivery(id, dto.version);
    }

    const existing = await this.checkVersion(id, dto.version);
    if (existing.status === nextStatus) return this.serializeOrder(existing);
    if (
      existing.status === 'Cancelled' ||
      STATUS_RANK[nextStatus] < STATUS_RANK[existing.status]
    ) {
      throw new BadRequestException(
        `Order cannot go from ${existing.status} to ${nextStatus}`,
      );
    }

    const order = await this.prisma.$transaction(async (tx) => {
      const updated = await this.updateAtVersion(tx, existing, {
        status: nextStatus,
      });
      await this.commitStockIfCooking(tx, existing, nextStatus);
      return updated;
    });

    const serialized = this.serializeOrder(order);

    if (nextStatus === 'Preparing') {
      this.eventsGateway.emitToRestaurant(
        order.restaurantId,
        SocketEvents.OrderPrintKot,
        serialized,
        order.outletId,
      );
      this.eventEmitter.emit('order.preparing', serialized);
    }

    this.emitUpdated(serialized);
    return serialized;
  }

  /** Ingredients are used once, when an order first leaves Pending/Confirmed. */
  private async commitStockIfCooking(
    tx: Prisma.TransactionClient,
    from: { id: string; status: OrderStatus; outletId: string | null },
    to: OrderStatus,
  ) {
    if (
      from.outletId &&
      PRE_PREP_STATUSES.includes(from.status) &&
      !PRE_PREP_STATUSES.includes(to)
    ) {
      await this.inventoryConsumptionService.commitOrderInventory(from.id, tx);
    }
  }

  private emitUpdated(serialized: any) {
    this.eventsGateway.emitToRestaurant(
      serialized.restaurantId,
      SocketEvents.OrderUpdated,
      serialized,
      serialized.outletId,
    );
  }

  async updateTable(id: string, tableId: string, isGuest = false) {
    const existing = await this.checkVersion(id);
    if (
      existing.status === 'Cancelled' ||
      (isGuest && existing.status === 'Delivered')
    ) {
      throw new BadRequestException(
        `A ${existing.status} order cannot be moved`,
      );
    }
    const table = await this.findUsableTable(existing.restaurantId, tableId);
    if (
      table.outletId &&
      existing.outletId &&
      table.outletId !== existing.outletId
    ) {
      throw new BadRequestException('That table belongs to another outlet');
    }

    const order = await this.prisma.$transaction(async (tx) => {
      const session =
        existing.orderType === 'Takeaway'
          ? null
          : await this.getOrCreateSession(
              existing.restaurantId,
              table.id,
              existing.outletId,
              tx,
            );
      return this.updateAtVersion(tx, existing, {
        tableId: table.id,
        sessionId: session?.id ?? null,
      });
    });

    const serialized = this.serializeOrder(order);
    this.emitUpdated(serialized);
    return serialized;
  }

  async cancelOrder(id: string, userId?: string, incomingVersion?: number) {
    const existing = await this.checkVersion(id, incomingVersion);

    if (userId) {
      const hasAccess = await this.hasPermission(
        userId,
        Permission.CancelOrders,
      );
      if (!hasAccess) {
        throw new ForbiddenException(
          'You do not have permission to cancel orders',
        );
      }

      const cancellableStates: OrderStatus[] = [
        'Pending',
        'Confirmed',
        'Preparing',
      ];
      if (!cancellableStates.includes(existing.status)) {
        throw new BadRequestException(
          `Order cannot be cancelled in state: ${existing.status}`,
        );
      }
    } else {
      if (existing.status !== 'Pending') {
        throw new BadRequestException(
          'Customers can only cancel pending orders',
        );
      }
    }

    const order = await this.prisma.$transaction(async (tx) => {
      const updated = await this.updateAtVersion(tx, existing, {
        status: 'Cancelled',
      });
      if (existing.outletId) {
        if (PRE_PREP_STATUSES.includes(existing.status)) {
          await this.inventoryConsumptionService.releaseOrderReservation(
            id,
            tx,
          );
        } else {
          await this.inventoryConsumptionService.recordPostPrepWastage(id, tx);
        }
      }
      await tx.platformFee.updateMany({
        where: { orderId: id },
        data: { isVoided: true },
      });
      return updated;
    });

    if (userId) {
      await this.auditService.logAction(
        order.restaurantId,
        userId,
        'Cancel Order',
        { orderId: order.id, status: existing.status },
      );
    }

    await this.tryAutoCloseSession(order.sessionId);

    const serialized = this.serializeOrder(order);
    this.eventsGateway.emitToRestaurant(
      order.restaurantId,
      SocketEvents.OrderUpdated,
      serialized,
      order.outletId,
    );
    return serialized;
  }

  async updateItems(
    id: string,
    newItems: Array<{ itemId: string; quantity: number }>,
    userId: string,
    notes?: string,
    incomingVersion?: number,
  ) {
    const hasAccess = await this.hasPermission(userId, Permission.ModifyOrders);
    if (!hasAccess) {
      throw new ForbiddenException(
        'You do not have permission to modify orders',
      );
    }

    const existing = await this.checkVersion(id, incomingVersion);

    if (existing.payment?.status === 'Paid') {
      throw new BadRequestException(
        'Paid orders are immutable; place a new order in the same TableSession instead',
      );
    }

    if (!PRE_PREP_STATUSES.includes(existing.status)) {
      throw new BadRequestException(
        `Order items are locked once in state: ${existing.status}; place add-ons as a new order in the TableSession`,
      );
    }

    const orderItems = await this.priceItems(
      existing.restaurantId,
      existing.outletId,
      newItems,
      new Set(existing.orderItems.map((i) => i.menuItemId)),
    );

    const taxRate = await this.getTaxRatePercent(existing.restaurantId);
    const { subtotal, tax, total } = this.computeTotals(orderItems, taxRate);

    const order = await this.prisma.$transaction(async (tx) => {
      if (existing.outletId) {
        await this.inventoryConsumptionService.releaseOrderReservation(id, tx);
      }

      await tx.orderItem.deleteMany({ where: { orderId: id } });

      const updated = await this.updateAtVersion(tx, existing, {
        subtotal,
        tax,
        total,
        ...(notes !== undefined ? { notes } : {}),
        orderItems: { create: orderItems },
      });

      if (updated.payment) {
        await tx.payment.update({
          where: { id: updated.payment.id },
          data: { amount: total },
        });
        updated.payment.amount = total;
      }

      await this.syncPlatformFeeTx(
        tx,
        existing.restaurantId,
        existing.outletId,
        id,
        total,
      );

      if (existing.outletId && orderItems.length > 0) {
        await this.inventoryConsumptionService.reserveOrderInventory(id, tx);
      }

      return updated;
    });

    await this.auditService.logAction(
      order.restaurantId,
      userId,
      'Modify Order Items',
      {
        orderId: order.id,
        oldTotal: existing.total,
        newTotal: total,
      },
    );

    const serialized = this.serializeOrder(order);
    this.eventsGateway.emitToRestaurant(
      order.restaurantId,
      SocketEvents.OrderUpdated,
      serialized,
      order.outletId,
    );
    return serialized;
  }

  async mergeOrders(
    targetOrderId: string,
    sourceOrderIds: string[],
    userId?: string,
    incomingVersion?: number,
  ) {
    const targetOrder = await this.checkVersion(targetOrderId, incomingVersion);

    if (targetOrder.payment?.status === 'Paid') {
      throw new BadRequestException('Cannot merge into a Paid order');
    }
    if (!PRE_PREP_STATUSES.includes(targetOrder.status)) {
      throw new BadRequestException(
        `Cannot merge into order in state ${targetOrder.status}`,
      );
    }

    const sourceOrders = await this.prisma.order.findMany({
      where: {
        id: { in: sourceOrderIds },
        restaurantId: targetOrder.restaurantId,
      },
      include: { orderItems: true, payment: true },
    });

    if (sourceOrders.length === 0) {
      throw new BadRequestException('No valid source orders found');
    }

    for (const sOrder of sourceOrders) {
      if (sOrder.id === targetOrderId) {
        throw new BadRequestException('Cannot merge an order into itself');
      }
      if (sOrder.payment?.status === 'Paid') {
        throw new BadRequestException(
          `Source order ${sOrder.id} is already Paid`,
        );
      }
      if (!PRE_PREP_STATUSES.includes(sOrder.status)) {
        throw new BadRequestException(
          `Source order ${sOrder.id} cannot be merged in state ${sOrder.status}`,
        );
      }
      if (targetOrder.sessionId && sOrder.sessionId !== targetOrder.sessionId) {
        throw new BadRequestException(
          'Can only merge unpaid orders belonging to the same TableSession',
        );
      }
    }

    const mergedMap = new Map<
      string,
      { menuItemId: string; name: string; unitPrice: number; quantity: number }
    >();

    for (const item of targetOrder.orderItems) {
      mergedMap.set(item.menuItemId, {
        menuItemId: item.menuItemId,
        name: item.name,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
      });
    }

    for (const sOrder of sourceOrders) {
      for (const item of sOrder.orderItems) {
        const existingItem = mergedMap.get(item.menuItemId);
        if (existingItem) {
          existingItem.quantity += item.quantity;
        } else {
          mergedMap.set(item.menuItemId, {
            menuItemId: item.menuItemId,
            name: item.name,
            unitPrice: item.unitPrice,
            quantity: item.quantity,
          });
        }
      }
    }

    const mergedItems = Array.from(mergedMap.values());
    const taxRate = await this.getTaxRatePercent(targetOrder.restaurantId);
    const { subtotal, tax, total } = this.computeTotals(mergedItems, taxRate);

    const cancelledSources: any[] = [];
    const updatedTarget = await this.prisma.$transaction(async (tx) => {
      if (targetOrder.outletId) {
        await this.inventoryConsumptionService.releaseOrderReservation(
          targetOrderId,
          tx,
        );
      }
      for (const sOrder of sourceOrders) {
        if (sOrder.outletId) {
          await this.inventoryConsumptionService.releaseOrderReservation(
            sOrder.id,
            tx,
          );
        }
      }

      await tx.orderItem.deleteMany({ where: { orderId: targetOrderId } });

      const updated = await this.updateAtVersion(tx, targetOrder, {
        subtotal,
        tax,
        total,
        orderItems: { create: mergedItems },
      });

      if (updated.payment) {
        await tx.payment.update({
          where: { id: updated.payment.id },
          data: { amount: total },
        });
        updated.payment.amount = total;
      }

      await this.syncPlatformFeeTx(
        tx,
        targetOrder.restaurantId,
        targetOrder.outletId,
        targetOrderId,
        total,
      );

      for (const sOrder of sourceOrders) {
        cancelledSources.push(
          await this.updateAtVersion(tx, sOrder, {
            status: 'Cancelled',
            notes: `Merged into order ${targetOrderId}`,
          }),
        );
        await tx.platformFee.updateMany({
          where: { orderId: sOrder.id },
          data: { isVoided: true },
        });
      }

      if (targetOrder.outletId && mergedItems.length > 0) {
        await this.inventoryConsumptionService.reserveOrderInventory(
          targetOrderId,
          tx,
        );
      }

      return updated;
    });

    if (userId) {
      await this.auditService.logAction(
        targetOrder.restaurantId,
        userId,
        'Merge Orders',
        { targetOrderId, sourceOrderIds },
      );
    }

    for (const source of cancelledSources) {
      this.emitUpdated(this.serializeOrder(source));
    }
    const serialized = this.serializeOrder(updatedTarget);
    this.eventsGateway.emitToRestaurant(
      targetOrder.restaurantId,
      SocketEvents.OrderUpdated,
      serialized,
      targetOrder.outletId,
    );
    return serialized;
  }

  async markItemsDelivered(id: string, itemIds: string[]) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: { orderItems: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status === 'Cancelled') {
      throw new BadRequestException('A Cancelled order cannot be delivered');
    }

    await this.prisma.orderItem.updateMany({
      where: {
        orderId: id,
        OR: [{ id: { in: itemIds } }, { menuItemId: { in: itemIds } }],
      },
      data: { isDelivered: true },
    });

    const refreshedItems = await this.prisma.orderItem.findMany({
      where: { orderId: id },
    });
    const allDelivered =
      refreshedItems.length > 0 && refreshedItems.every((i) => i.isDelivered);

    if (allDelivered) {
      return this.confirmDelivery(id);
    }

    const updatedOrder = await this.prisma.order.update({
      where: { id },
      data: { version: { increment: 1 } },
      include: { orderItems: true, table: true, payment: true, customer: true },
    });

    const serialized = this.serializeOrder(updatedOrder);
    this.eventsGateway.emitToRestaurant(
      updatedOrder.restaurantId,
      SocketEvents.OrderUpdated,
      serialized,
      updatedOrder.outletId,
    );

    return serialized;
  }

  /**
   * Confirms order delivery and reconciles any active RobotDispatch stop & cabinets.
   */
  async confirmDelivery(id: string, incomingVersion?: number) {
    const existing = await this.checkVersion(id, incomingVersion);
    if (existing.status === 'Cancelled') {
      throw new BadRequestException('A Cancelled order cannot be delivered');
    }
    if (existing.status === 'Delivered') return this.serializeOrder(existing);

    const order = await this.prisma.$transaction(async (tx) => {
      await tx.orderItem.updateMany({
        where: { orderId: id },
        data: { isDelivered: true },
      });

      const updated = await this.updateAtVersion(tx, existing, {
        status: 'Delivered',
      });
      await this.commitStockIfCooking(tx, existing, 'Delivered');

      // Reconcile any InTransit RobotDispatch containing this order
      const activeDispatches = await tx.delivery.findMany({
        where: {
          restaurantId: updated.restaurantId,
          status: 'InTransit',
        },
      });

      for (const dispatch of activeDispatches) {
        const stops = (dispatch.stops as any[]) || [];
        const stopIndex = stops.findIndex((s) => s.orderId === id);
        if (stopIndex === -1 || stops[stopIndex].status === 'Delivered') {
          continue;
        }

        const targetStop = stops[stopIndex];
        stops[stopIndex] = {
          ...targetStop,
          status: 'Delivered',
          deliveredAt: new Date().toISOString(),
        };

        const allDone = stops.every(
          (s) => s.status === 'Delivered' || s.status === 'Cancelled',
        );

        const robot = await tx.robot.findUnique({
          where: { id: dispatch.robotId },
        });

        if (robot) {
          const cabs =
            (robot.cabinets as Array<{ id: string; status: string }>) || [];
          const freedCabinets = cabs.map((c) => ({
            ...c,
            status: (targetStop.cabinets || []).includes(c.id)
              ? 'Free'
              : c.status,
          }));

          await tx.robot.update({
            where: { id: robot.id },
            data: {
              cabinets: freedCabinets,
              ...(allDone ? { status: 'Idle', currentDeliveryId: null } : {}),
            },
          });
        }

        const updatedDispatch = await tx.delivery.update({
          where: { id: dispatch.id },
          data: {
            stops,
            status: allDone ? 'Completed' : 'InTransit',
          },
        });

        this.eventsGateway.emitToRestaurant(
          updatedDispatch.restaurantId,
          SocketEvents.DeliveryUpdated,
          updatedDispatch,
          updatedDispatch.outletId,
        );
      }

      return updated;
    });

    await this.tryAutoCloseSession(order.sessionId);

    const serialized = this.serializeOrder(order);
    this.eventsGateway.emitToRestaurant(
      order.restaurantId,
      SocketEvents.OrderUpdated,
      serialized,
      order.outletId,
    );
    return serialized;
  }

  async markAsPaid(
    id: string,
    userId: string,
    method?: PaymentMethod,
    transactionId?: string,
  ) {
    const hasAccess = await this.hasPermission(
      userId,
      Permission.SettlePayments,
    );
    if (!hasAccess) {
      throw new ForbiddenException(
        'You do not have permission to mark orders as paid',
      );
    }

    const order = await this.prisma.order
      .update({
        where: { id, status: { not: 'Cancelled' } },
        data: {
          payment: {
            update: {
              status: 'Paid',
              ...(method ? { method } : {}),
              ...(transactionId ? { transaction_id: transactionId } : {}),
            },
          },
        },
        include: {
          orderItems: true,
          payment: true,
          table: true,
          customer: true,
          restaurant: true,
        },
      })
      .catch((err) => {
        if (isNotFound(err)) {
          throw new BadRequestException('A Cancelled order cannot be paid');
        }
        throw err;
      });

    await this.auditService.logAction(order.restaurantId, userId, 'Mark Paid', {
      orderId: order.id,
      amount: order.total,
      method: order.payment?.method,
    });

    await this.tryAutoCloseSession(order.sessionId);

    const serialized = this.serializeOrder(order);
    this.eventsGateway.emitToRestaurant(
      order.restaurantId,
      SocketEvents.OrderUpdated,
      serialized,
      order.outletId,
    );
    this.eventsGateway.emitToRestaurant(
      order.restaurantId,
      SocketEvents.OrderPrintReceipt,
      serialized,
      order.outletId,
    );
    this.eventEmitter.emit('order.settled', serialized);
    return serialized;
  }

  async getUnpaidSummary(
    restaurantId: string,
    customerId?: string,
    sessionId?: string,
    customerPhone?: string,
  ) {
    if (!customerId && !sessionId && !customerPhone) {
      throw new BadRequestException(
        'CustomerId, sessionId or customerPhone is required',
      );
    }

    let resolvedCustomerId = customerId;
    if (customerPhone && !resolvedCustomerId) {
      const customer = await this.prisma.customer.findFirst({
        where: { restaurantId, phone: customerPhone },
      });
      if (customer) resolvedCustomerId = customer.id;
    }

    const unpaidOrders = await this.prisma.order.findMany({
      where: {
        restaurantId,
        payment: { status: 'Pending' },
        OR: [
          ...(resolvedCustomerId ? [{ customerId: resolvedCustomerId }] : []),
          ...(sessionId ? [{ sessionId }] : []),
        ],
        status: { not: 'Cancelled' },
      },
      include: { payment: true },
    });

    const totalUnpaid = unpaidOrders.reduce((sum, o) => sum + o.total, 0);
    return {
      count: unpaidOrders.length,
      total: totalUnpaid,
      orderIds: unpaidOrders.map((o) => o.id),
    };
  }

  async getUnpaidGroups(restaurantId: string, outletId?: string) {
    const unpaidOrders = await this.prisma.order.findMany({
      where: {
        restaurantId,
        ...(outletId ? { outletId } : {}),
        payment: { status: 'Pending' },
        status: { not: 'Cancelled' },
      },
      include: {
        orderItems: true,
        payment: true,
        customer: true,
        table: true,
        session: true,
      },
    });

    const groups: Record<
      string,
      {
        sessionId: string | null;
        dbSessionId: string | null;
        sessionStatus?: string;
        customerId: string | null;
        customer: any;
        table: any;
        total: number;
        count: number;
        orderIds: string[];
        lastOrderAt: Date;
      }
    > = {};

    for (const order of unpaidOrders) {
      // Server-side TableSession is canonical; takeaway orders group by their own order.id
      const gid = order.sessionId ?? `takeaway:${order.id}`;
      if (!groups[gid]) {
        groups[gid] = {
          sessionId: order.sessionId,
          dbSessionId: order.sessionId,
          sessionStatus: order.session?.status,
          customerId: order.customerId,
          customer: order.customer,
          table: order.table,
          total: 0,
          count: 0,
          orderIds: [],
          lastOrderAt: order.createdAt,
        };
      }
      groups[gid].total += order.total;
      groups[gid].count += 1;
      groups[gid].orderIds.push(order.id);
      if (order.createdAt > groups[gid].lastOrderAt) {
        groups[gid].lastOrderAt = order.createdAt;
      }
    }

    return Object.values(groups).sort(
      (a, b) => b.lastOrderAt.getTime() - a.lastOrderAt.getTime(),
    );
  }

  async markPaidBulk(
    restaurantId: string,
    orderIds: string[],
    userId: string,
    method?: PaymentMethod,
  ) {
    if (!orderIds || orderIds.length === 0) return { success: true, count: 0 };

    const hasAccess = await this.hasPermission(
      userId,
      Permission.SettlePayments,
    );
    if (!hasAccess) {
      throw new ForbiddenException(
        'You do not have permission to settle payments',
      );
    }

    await this.prisma.payment.updateMany({
      where: {
        orderId: { in: orderIds },
        order: { restaurantId, status: { not: 'Cancelled' } },
      },
      data: {
        status: 'Paid',
        ...(method ? { method } : {}),
      },
    });

    const updatedOrders = await this.prisma.order.findMany({
      where: {
        id: { in: orderIds },
        restaurantId,
        status: { not: 'Cancelled' },
      },
      include: {
        orderItems: true,
        payment: true,
        table: true,
        customer: true,
        restaurant: true,
      },
    });

    const totalAmount = updatedOrders.reduce((sum, o) => sum + o.total, 0);
    await this.auditService.logAction(
      restaurantId,
      userId,
      'Settle Payment Bulk',
      {
        orderIds: updatedOrders.map((o) => o.id),
        count: updatedOrders.length,
        totalAmount,
        method,
      },
    );

    for (const order of updatedOrders) {
      const serialized = this.serializeOrder(order);
      this.eventsGateway.emitToRestaurant(
        restaurantId,
        SocketEvents.OrderUpdated,
        serialized,
        order.outletId,
      );
      this.eventsGateway.emitToRestaurant(
        restaurantId,
        SocketEvents.OrderPrintReceipt,
        serialized,
        order.outletId,
      );
      this.eventEmitter.emit('order.settled', serialized);
    }

    const sessionIds = [
      ...new Set(updatedOrders.map((o) => o.sessionId).filter(Boolean)),
    ];
    for (const sid of sessionIds) {
      await this.tryAutoCloseSession(sid);
    }

    return { success: true, count: updatedOrders.length };
  }

  @Cron(CronExpression.EVERY_HOUR)
  async cleanupStaleOrders() {
    this.logger.log('Running stale orders cleanup...');
    const cutoff = new Date(Date.now() - 8 * 60 * 60 * 1000);

    try {
      const staleOrders = await this.prisma.order.findMany({
        where: {
          status: 'Pending',
          createdAt: { lt: cutoff },
          ...NO_MONEY_TAKEN,
        },
        select: { id: true, outletId: true },
      });

      if (staleOrders.length > 0) {
        let deleted = 0;
        for (const stale of staleOrders) {
          try {
            await this.prisma.$transaction(async (tx) => {
              // It may have been paid or accepted since the list was read
              const stillStale = await tx.order.findFirst({
                where: { id: stale.id, status: 'Pending', ...NO_MONEY_TAKEN },
                select: { id: true },
              });
              if (!stillStale) return;
              if (stale.outletId) {
                await this.inventoryConsumptionService.releaseOrderReservation(
                  stale.id,
                  tx,
                );
              }
              await tx.payment.deleteMany({ where: { orderId: stale.id } });
              await tx.platformFee.deleteMany({ where: { orderId: stale.id } });
              await tx.order.delete({ where: { id: stale.id } });
              deleted++;
            });
          } catch (error) {
            this.logger.error(`Could not clean up order ${stale.id}`, error);
          }
        }
        this.logger.log(
          `Cleanup complete: Deleted ${deleted} stale pending order(s).`,
        );
      }

      const sessionCutoff = new Date(Date.now() - 120 * 60 * 1000);
      const expiredSessions = await this.prisma.tableSession.updateMany({
        where: {
          status: 'Active',
          lastActivityAt: { lt: sessionCutoff },
        },
        data: { status: 'Expired' },
      });
      if (expiredSessions.count > 0) {
        this.logger.log(
          `Cleanup: Marked ${expiredSessions.count} inactive sessions as Expired.`,
        );
      }
    } catch (error) {
      this.logger.error('Error during stale orders cleanup:', error);
    }
  }
}
