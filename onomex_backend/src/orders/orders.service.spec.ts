import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { OrdersService } from './orders.service';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../events/events.gateway';
import { InventoryConsumptionService } from '../inventory/inventory-consumption.service';
import { AuditService } from '../audit/audit.service';
import { UsersService } from '../users/users.service';
import { EventEmitter2 } from '@nestjs/event-emitter';

function makePrisma() {
  const client: any = {
    order: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
      delete: jest.fn(),
    },
    orderItem: {
      deleteMany: jest.fn(),
      updateMany: jest.fn(),
      findMany: jest.fn(),
    },
    menuItem: { findMany: jest.fn() },
    table: {
      findFirst: jest
        .fn()
        .mockResolvedValue({ id: 'table-1', outletId: 'outlet-1' }),
    },
    outlet: { findFirst: jest.fn().mockResolvedValue({ id: 'outlet-1' }) },
    restaurantSettings: { findUnique: jest.fn().mockResolvedValue(null) },
    tableSession: {
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    payment: {
      update: jest.fn(),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    platformFee: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    delivery: { findMany: jest.fn().mockResolvedValue([]), update: jest.fn() },
    robot: { findUnique: jest.fn(), update: jest.fn() },
    customer: { findFirst: jest.fn() },
    $transaction: jest.fn(),
  };
  client.$transaction.mockImplementation((cb: any) => cb(client));
  return client;
}

const makeOrder = (overrides: any = {}) => ({
  id: 'order-1',
  restaurantId: 'rest-1',
  outletId: 'outlet-1',
  tableId: 'table-1',
  sessionId: 'sess-db-1',
  customerId: null,
  customer_session_id: 'sess-abc',
  orderType: 'DineIn',
  orderItems: [
    {
      id: 'oi-1',
      menuItemId: 'item-1',
      name: 'Biryani',
      unitPrice: 150,
      quantity: 2,
      isDelivered: false,
    },
  ],
  subtotal: 300,
  tax: 0,
  total: 300,
  status: 'Pending',
  notes: null,
  version: 0,
  kotPrinted: false,
  kotPrintedAt: null,
  receiptPrinted: false,
  receiptPrintedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  payment: { id: 'pay-1', amount: 300, status: 'Pending', method: 'Cash' },
  table: { id: 'table-1', table_number: '5' },
  customer: null,
  session: null,
  ...overrides,
});

describe('OrdersService', () => {
  let service: OrdersService;
  let prisma: ReturnType<typeof makePrisma>;
  let eventsGateway: jest.Mocked<Pick<EventsGateway, 'emitToRestaurant'>>;
  let usersService: jest.Mocked<Pick<UsersService, 'findById'>>;
  let inventoryConsumption: jest.Mocked<
    Pick<
      InventoryConsumptionService,
      | 'reserveOrderInventory'
      | 'commitOrderInventory'
      | 'releaseOrderReservation'
      | 'recordPostPrepWastage'
    >
  >;
  let auditService: jest.Mocked<Pick<AuditService, 'logAction'>>;
  let eventEmitter: jest.Mocked<Pick<EventEmitter2, 'emit'>>;

  beforeEach(async () => {
    prisma = makePrisma();
    eventsGateway = { emitToRestaurant: jest.fn() };
    usersService = { findById: jest.fn() };
    inventoryConsumption = {
      reserveOrderInventory: jest.fn().mockResolvedValue(undefined),
      commitOrderInventory: jest.fn().mockResolvedValue(undefined),
      releaseOrderReservation: jest.fn().mockResolvedValue(undefined),
      recordPostPrepWastage: jest.fn().mockResolvedValue(undefined),
    };
    auditService = { logAction: jest.fn().mockResolvedValue(undefined) };
    eventEmitter = { emit: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrdersService,
        { provide: PrismaService, useValue: prisma },
        { provide: EventsGateway, useValue: eventsGateway },
        {
          provide: InventoryConsumptionService,
          useValue: inventoryConsumption,
        },
        { provide: AuditService, useValue: auditService },
        { provide: UsersService, useValue: usersService },
        { provide: EventEmitter2, useValue: eventEmitter },
      ],
    }).compile();

    service = module.get<OrdersService>(OrdersService);
  });

  describe('create (ADR 0002 & ADR 0004)', () => {
    it('forbids unauthenticated clients from setting paymentStatus to Paid', async () => {
      prisma.menuItem.findMany.mockResolvedValue([
        { id: 'item-1', name: 'Biryani', price: 150, is_available: true },
      ]);

      await expect(
        service.create({
          restaurantId: 'rest-1',
          tableId: 'table-1',
          items: [{ itemId: 'item-1', quantity: 1 }],
          paymentStatus: 'Paid',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('computes server tax, reserves inventory, and creates PlatformFee atomically', async () => {
      prisma.menuItem.findMany.mockResolvedValue([
        { id: 'item-1', name: 'Biryani', price: 200, is_available: true },
      ]);
      prisma.restaurantSettings.findUnique.mockResolvedValue({
        paymentSettings: { gstRate: 5 },
      });
      prisma.tableSession.findFirst.mockResolvedValue({
        id: 'sess-db-1',
        lastActivityAt: new Date(),
      });
      prisma.tableSession.update.mockResolvedValue({});
      prisma.order.create.mockResolvedValue(
        makeOrder({ subtotal: 200, tax: 10, total: 210 }),
      );

      const created = await service.create({
        restaurantId: 'rest-1',
        outletId: 'outlet-1',
        tableId: 'table-1',
        items: [{ itemId: 'item-1', quantity: 1 }],
      });

      expect(created.total).toBe(210);
      expect(inventoryConsumption.reserveOrderInventory).toHaveBeenCalled();
      expect(prisma.platformFee.create).toHaveBeenCalled();
    });
  });

  describe('findOne', () => {
    it('returns serialized order when found', async () => {
      const order = makeOrder();
      prisma.order.findUnique.mockResolvedValue(order);
      const result = await service.findOne('order-1');
      expect(result.id).toBe('order-1');
      expect(result.items[0].itemId).toBe('item-1');
    });

    it('returns null when order does not exist', async () => {
      prisma.order.findUnique.mockResolvedValue(null);
      prisma.order.findFirst.mockResolvedValue(null);
      const result = await service.findOne('nonexistent');
      expect(result).toBeNull();
    });
  });

  describe('getSummary', () => {
    it('correctly tallies Pending, Preparing, and Delivered counts', async () => {
      prisma.order.findMany.mockResolvedValue([
        { status: 'Pending' },
        { status: 'Pending' },
        { status: 'Confirmed' },
        { status: 'Preparing' },
        { status: 'Delivered' },
        { status: 'Cancelled' },
      ]);
      const summary = await service.getSummary('rest-1');
      expect(summary).toEqual({ pending: 2, preparing: 2, completed: 1 });
    });
  });

  describe('updateStatus', () => {
    it('throws ConflictException on stale version', async () => {
      prisma.order.findUnique.mockResolvedValue(makeOrder({ version: 5 }));

      await expect(
        service.updateStatus('order-1', { status: 'Confirmed', version: 3 }),
      ).rejects.toThrow(ConflictException);
    });

    it('commits StockOut and emits order:print_kot when transitioning to Preparing', async () => {
      const existingOrder = makeOrder({ status: 'Confirmed', version: 1 });
      const updatedOrder = makeOrder({ status: 'Preparing', version: 2 });
      prisma.order.findUnique.mockResolvedValue(existingOrder);
      prisma.order.update.mockResolvedValue(updatedOrder);

      await service.updateStatus('order-1', {
        status: 'Preparing',
        version: 1,
      });

      expect(inventoryConsumption.commitOrderInventory).toHaveBeenCalledWith(
        'order-1',
        prisma,
      );
      expect(eventsGateway.emitToRestaurant).toHaveBeenCalledWith(
        'rest-1',
        'order:print_kot',
        expect.objectContaining({ id: 'order-1', status: 'Preparing' }),
        'outlet-1',
      );
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        'order.preparing',
        expect.objectContaining({ id: 'order-1' }),
      );
    });

    it('does NOT emit order:print_kot when already in Preparing', async () => {
      const existingOrder = makeOrder({ status: 'Preparing', version: 1 });
      const updatedOrder = makeOrder({ status: 'Ready', version: 2 });
      prisma.order.findUnique.mockResolvedValue(existingOrder);
      prisma.order.update.mockResolvedValue(updatedOrder);

      await service.updateStatus('order-1', { status: 'Ready', version: 1 });

      const kotCalls = (
        eventsGateway.emitToRestaurant as jest.Mock
      ).mock.calls.filter((c) => c[1] === 'order:print_kot');
      expect(kotCalls).toHaveLength(0);
    });
  });

  describe('cancelOrder', () => {
    it('customers can cancel a Pending order and release reservation', async () => {
      const order = makeOrder({ status: 'Pending' });
      prisma.order.findUnique.mockResolvedValue(order);
      prisma.order.update.mockResolvedValue({ ...order, status: 'Cancelled' });

      const result = await service.cancelOrder('order-1');
      expect(result.status).toBe('Cancelled');
      expect(inventoryConsumption.releaseOrderReservation).toHaveBeenCalled();
      expect(prisma.platformFee.updateMany).toHaveBeenCalledWith({
        where: { orderId: 'order-1' },
        data: { isVoided: true },
      });
    });

    it('records Wastage when Owner cancels a Preparing order', async () => {
      const order = makeOrder({ status: 'Preparing', version: 1 });
      prisma.order.findUnique.mockResolvedValue(order);
      usersService.findById.mockResolvedValue({
        role: 'Owner',
        dashboard_config: [],
      } as any);
      prisma.order.update.mockResolvedValue({ ...order, status: 'Cancelled' });

      const result = await service.cancelOrder('order-1', 'user-owner');
      expect(result.status).toBe('Cancelled');
      expect(inventoryConsumption.recordPostPrepWastage).toHaveBeenCalled();
    });

    it('throws ForbiddenException when staff lacks CancelOrders permission', async () => {
      const order = makeOrder({ status: 'Preparing', version: 1 });
      prisma.order.findUnique.mockResolvedValue(order);
      usersService.findById.mockResolvedValue({
        role: 'Kitchen',
        dashboard_config: ['CancelOrders'], // ignored for auth!
      } as any);

      await expect(
        service.cancelOrder('order-1', 'user-kitchen'),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('updateItems (ADR 0004 immutability)', () => {
    it('rejects item modification once Order enters Preparing', async () => {
      prisma.order.findUnique.mockResolvedValue(
        makeOrder({ status: 'Preparing' }),
      );
      usersService.findById.mockResolvedValue({ role: 'Owner' } as any);

      await expect(
        service.updateItems(
          'order-1',
          [{ itemId: 'item-1', quantity: 3 }],
          'user-owner',
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('markItemsDelivered', () => {
    it('sets status to Delivered when all items are delivered', async () => {
      const order = makeOrder({
        orderItems: [
          {
            id: 'oi-1',
            menuItemId: 'item-1',
            name: 'A',
            unitPrice: 100,
            quantity: 1,
            isDelivered: true,
          },
          {
            id: 'oi-2',
            menuItemId: 'item-2',
            name: 'B',
            unitPrice: 100,
            quantity: 1,
            isDelivered: true,
          },
        ],
        status: 'Ready',
      });
      prisma.order.findUnique.mockResolvedValue(order);
      prisma.orderItem.findMany.mockResolvedValue(order.orderItems);
      prisma.order.update.mockResolvedValue({ ...order, status: 'Delivered' });

      const result = await service.markItemsDelivered('order-1', [
        'item-1',
        'item-2',
      ]);
      expect(result.status).toBe('Delivered');
    });

    it('throws NotFoundException for unknown order', async () => {
      prisma.order.findUnique.mockResolvedValue(null);
      await expect(
        service.markItemsDelivered('ghost', ['item-1']),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('getOrCreateSession', () => {
    it('expires old session and creates a new one after 90 min inactivity', async () => {
      const oldSession = {
        id: 'sess-old',
        status: 'Active',
        lastActivityAt: new Date(Date.now() - 100 * 60 * 1000),
      };
      const newSession = { id: 'sess-new', status: 'Active' };
      prisma.tableSession.findFirst.mockResolvedValue(oldSession);
      prisma.tableSession.update.mockResolvedValue({
        ...oldSession,
        status: 'Expired',
      });
      prisma.tableSession.create.mockResolvedValue(newSession);

      const session = await service.getOrCreateSession('rest-1', 'table-1');
      expect(session.id).toBe('sess-new');
    });
  });

  describe('mergeOrders', () => {
    it('accumulates quantities for duplicate items in same TableSession', async () => {
      const targetOrder = makeOrder({
        orderItems: [
          {
            id: 'oi-1',
            menuItemId: 'item-1',
            name: 'Biryani',
            unitPrice: 150,
            quantity: 1,
            isDelivered: false,
          },
        ],
        version: 0,
      });
      const sourceOrder = makeOrder({
        id: 'order-2',
        orderItems: [
          {
            id: 'oi-2',
            menuItemId: 'item-1',
            name: 'Biryani',
            unitPrice: 150,
            quantity: 2,
            isDelivered: false,
          },
        ],
      });

      prisma.order.findUnique.mockResolvedValue(targetOrder);
      prisma.order.findMany.mockResolvedValue([sourceOrder]);
      prisma.order.update.mockResolvedValue({
        ...targetOrder,
        orderItems: [
          {
            id: 'oi-1',
            menuItemId: 'item-1',
            name: 'Biryani',
            unitPrice: 150,
            quantity: 3,
            isDelivered: false,
          },
        ],
      });

      const result = await service.mergeOrders('order-1', ['order-2']);
      const biryani = result.items.find((i: any) => i.itemId === 'item-1');
      expect(biryani.quantity).toBe(3);
    });

    it('rejects merging across different TableSessions', async () => {
      const targetOrder = makeOrder({ sessionId: 'sess-1' });
      const sourceOrder = makeOrder({ id: 'order-2', sessionId: 'sess-2' });
      prisma.order.findUnique.mockResolvedValue(targetOrder);
      prisma.order.findMany.mockResolvedValue([sourceOrder]);

      await expect(service.mergeOrders('order-1', ['order-2'])).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('getUnpaidSummary', () => {
    it('returns correct total and orderIds for session', async () => {
      prisma.order.findMany.mockResolvedValue([
        { id: 'o1', total: 200, payment: { status: 'Pending' } },
        { id: 'o2', total: 150, payment: { status: 'Pending' } },
      ]);

      const result = await service.getUnpaidSummary(
        'rest-1',
        undefined,
        'sess-db-1',
      );
      expect(result.total).toBe(350);
      expect(result.orderIds).toEqual(['o1', 'o2']);
      expect(result.count).toBe(2);
    });
  });
});
