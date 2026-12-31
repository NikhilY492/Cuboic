import { INestApplication } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import request from 'supertest';
import { fakeTable } from '../../test/support/fake-table';
import { as, createHttpApp } from '../../test/support/http-app';
import { AuditService } from '../audit/audit.service';
import { EventsGateway } from '../events/events.gateway';
import { InventoryConsumptionService } from '../inventory/inventory-consumption.service';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from '../users/users.service';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';

describe('Order lifecycle over HTTP', () => {
  let app: INestApplication;
  let db: any;
  let stock: Record<string, jest.Mock>;
  let emit: jest.Mock;
  let role: string;

  const user = () =>
    as({
      sub: 'u1',
      role,
      restaurantId: 'rest-1',
      permissions: ['ModifyOrders', 'SettlePayments', 'CancelOrders'],
    });

  const order = (over: any = {}) => ({
    id: 'o1',
    restaurantId: 'rest-1',
    outletId: 'out-1',
    tableId: 't1',
    sessionId: 's1',
    orderType: 'DineIn',
    status: 'Pending',
    version: 0,
    total: 100,
    createdAt: new Date(),
    orderItems: [
      {
        id: 'oi1',
        menuItemId: 'm1',
        name: 'Dosa',
        unitPrice: 100,
        quantity: 1,
      },
    ],
    payment: { id: 'p1', status: 'Pending', method: 'Cash' },
    ...over,
  });

  async function boot(orders: any[]) {
    role = 'Owner';
    db = {
      order: fakeTable(orders),
      orderItem: fakeTable([]),
      menuItem: fakeTable([
        {
          id: 'm1',
          restaurantId: 'rest-1',
          name: 'Dosa',
          price: 100,
          is_available: true,
        },
        {
          id: 'm-off',
          restaurantId: 'rest-1',
          name: 'Off',
          price: 100,
          is_available: false,
        },
      ]),
      table: fakeTable([
        {
          id: 't1',
          restaurantId: 'rest-1',
          outletId: 'out-1',
          table_number: '1',
          is_active: true,
        },
        {
          id: 't2',
          restaurantId: 'rest-1',
          outletId: 'out-1',
          table_number: '2',
          is_active: true,
        },
        {
          id: 't-off',
          restaurantId: 'rest-1',
          outletId: 'out-1',
          table_number: '3',
          is_active: false,
        },
        {
          id: 't-other',
          restaurantId: 'rest-2',
          outletId: 'out-2',
          table_number: '1',
          is_active: true,
        },
      ]),
      outlet: fakeTable([
        { id: 'out-1', restaurantId: 'rest-1', is_active: true },
        { id: 'out-2', restaurantId: 'rest-2', is_active: true },
      ]),
      tableSession: fakeTable([
        {
          id: 's1',
          restaurantId: 'rest-1',
          tableId: 't1',
          status: 'Active',
          lastActivityAt: new Date(),
        },
      ]),
      restaurantSettings: fakeTable([]),
      payment: fakeTable(
        orders.map((o) => ({ ...o.payment, orderId: o.id, order: o })),
      ),
      platformFee: fakeTable([]),
      delivery: fakeTable([]),
      robot: fakeTable([]),
    };
    db.$transaction = (cb: any) => cb(db);
    stock = {
      reserveOrderInventory: jest.fn(),
      commitOrderInventory: jest.fn(),
      releaseOrderReservation: jest.fn(),
      recordPostPrepWastage: jest.fn(),
    };
    emit = jest.fn();
    app = await createHttpApp(
      [OrdersController],
      [
        OrdersService,
        { provide: PrismaService, useValue: db },
        { provide: EventsGateway, useValue: { emitToRestaurant: emit } },
        { provide: InventoryConsumptionService, useValue: stock },
        { provide: AuditService, useValue: { logAction: jest.fn() } },
        {
          provide: UsersService,
          useValue: { findById: async () => ({ role }) },
        },
        { provide: EventEmitter2, useValue: { emit: jest.fn() } },
      ],
    );
  }
  afterEach(() => app.close());

  const patch = (path: string, body: any = {}, guest = false) => {
    const req = request(app.getHttpServer()).patch(path);
    return (guest ? req : req.set(user())).send(body);
  };
  const post = (body: any) =>
    request(app.getHttpServer())
      .post('/orders')
      .send({
        restaurantId: 'rest-1',
        tableId: 't1',
        items: [{ itemId: 'm1', quantity: 1 }],
        ...body,
      });

  describe('status changes', () => {
    it.each(['Delivered', 'Cancelled'])(
      'a %s order cannot be reopened',
      async (status) => {
        await boot([order({ status })]);
        await patch('/orders/o1/status', { status: 'Preparing' }).expect(400);
        expect(db.order.rows[0].status).toBe(status);
      },
    );

    it('an order being prepared cannot go back to Confirmed', async () => {
      await boot([order({ status: 'Preparing' })]);
      await patch('/orders/o1/status', { status: 'Confirmed' }).expect(400);
    });

    it('repeating the current status changes nothing', async () => {
      await boot([order({ status: 'Preparing', version: 3 })]);
      await patch('/orders/o1/status', { status: 'Preparing' }).expect(200);
      expect(db.order.rows[0].version).toBe(3);
      expect(stock.commitOrderInventory).not.toHaveBeenCalled();
    });

    it.each(['Ready', 'Delivered'])(
      'stock is deducted when Preparing is skipped (→ %s)',
      async (status) => {
        await boot([order({ status: 'Confirmed' })]);
        await patch('/orders/o1/status', { status }).expect(200);
        expect(stock.commitOrderInventory).toHaveBeenCalledTimes(1);
      },
    );

    it('stock is deducted once across Preparing → Ready → Delivered', async () => {
      await boot([order({ status: 'Confirmed' })]);
      for (const status of ['Preparing', 'Ready', 'Delivered']) {
        await patch('/orders/o1/status', { status }).expect(200);
      }
      expect(stock.commitOrderInventory).toHaveBeenCalledTimes(1);
    });

    it('two simultaneous updates cannot both win', async () => {
      await boot([order({ status: 'Confirmed', version: 1 })]);
      const codes = await Promise.all(
        [1, 2].map(() =>
          patch('/orders/o1/status', { status: 'Preparing', version: 1 }).then(
            (r) => r.status,
          ),
        ),
      );
      expect(codes.sort()).toEqual([200, 409]);
    });

    it('cancelling through the status route needs the cancel permission', async () => {
      await boot([order()]);
      role = 'Kitchen';
      await patch('/orders/o1/status', { status: 'Cancelled' }).expect(403);
      expect(db.order.rows[0].status).toBe('Pending');
    });
  });

  describe('delivery confirmation', () => {
    it('a cancelled order cannot be delivered', async () => {
      await boot([order({ status: 'Cancelled' })]);
      await patch('/orders/o1/confirm').expect(400);
      expect(db.order.rows[0].status).toBe('Cancelled');
    });

    it('deducts stock if the kitchen never marked it Preparing', async () => {
      await boot([order({ status: 'Pending' })]);
      await patch('/orders/o1/confirm').expect(200);
      expect(stock.commitOrderInventory).toHaveBeenCalledTimes(1);
    });
  });

  describe('payment', () => {
    it('a cancelled order cannot be marked paid', async () => {
      await boot([order({ status: 'Cancelled' })]);
      await patch('/orders/o1/pay').expect(400);
    });

    it('bulk settlement skips cancelled orders', async () => {
      await boot([order(), order({ id: 'o2', status: 'Cancelled' })]);
      const res = await patch('/orders/mark-paid-bulk', {
        orderIds: ['o1', 'o2'],
      }).expect(200);
      expect(res.body.count).toBe(1);
    });
  });

  describe('editing items', () => {
    it.each([
      ['negative quantity', [{ itemId: 'm1', quantity: -2 }]],
      ['zero quantity', [{ itemId: 'm1', quantity: 0 }]],
      ['fractional quantity', [{ itemId: 'm1', quantity: 1.5 }]],
      ['no items', []],
      [
        'an unavailable dish that was not on the order',
        [{ itemId: 'm-off', quantity: 1 }],
      ],
    ])('rejects %s', async (_name, items) => {
      await boot([order()]);
      await patch('/orders/o1/items', { items }).expect(400);
    });

    it('accepts a valid edit', async () => {
      await boot([order()]);
      await patch('/orders/o1/items', {
        items: [{ itemId: 'm1', quantity: 3 }],
        notes: 'no onion',
        version: 0,
      }).expect(200);
      expect(db.order.rows[0].total).toBe(300);
    });

    it('keeps a dish that sold out after it was ordered', async () => {
      await boot([
        order({
          orderItems: [
            {
              id: 'oi1',
              menuItemId: 'm-off',
              name: 'Off',
              unitPrice: 100,
              quantity: 1,
            },
          ],
        }),
      ]);
      await patch('/orders/o1/items', {
        items: [{ itemId: 'm-off', quantity: 1 }],
      }).expect(200);
    });
  });

  it('merging announces the cancelled source orders too', async () => {
    await boot([order(), order({ id: 'o2' })]);
    await request(app.getHttpServer())
      .post('/orders/merge')
      .set(user())
      .send({ targetOrderId: 'o1', sourceOrderIds: ['o2'] })
      .expect(201);
    const updated = emit.mock.calls
      .filter((c) => c[1] === 'order:updated')
      .map((c) => [c[2].id, c[2].status]);
    expect(updated).toEqual(
      expect.arrayContaining([
        ['o1', 'Pending'],
        ['o2', 'Cancelled'],
      ]),
    );
  });

  describe('creating an order', () => {
    it.each([
      ["another restaurant's table", { tableId: 't-other' }],
      ['an inactive table', { tableId: 't-off' }],
      ['an unknown table', { tableId: 'nope' }],
      ["another restaurant's outlet", { outletId: 'out-2' }],
      ['dine-in without a table', { tableId: undefined }],
    ])('rejects %s', async (_name, body) => {
      await boot([]);
      await post(body).expect(400);
      expect(db.order.rows).toHaveLength(0);
    });

    it('takeaway works without a table and reuses one Takeaway table', async () => {
      await boot([]);
      await post({ orderType: 'Takeaway', tableId: undefined }).expect(201);
      await post({ orderType: 'Takeaway', tableId: 'takeaway_virtual' }).expect(
        201,
      );
      const takeaway = db.table.rows.filter(
        (t: any) => t.table_number === 'Takeaway',
      );
      expect(takeaway).toHaveLength(1);
      expect(db.order.rows.map((o: any) => o.tableId)).toEqual([
        takeaway[0].id,
        takeaway[0].id,
      ]);
    });
  });

  describe('moving to another table', () => {
    it('moves the order into the session of the new table', async () => {
      await boot([order()]);
      await patch('/orders/o1/table', { tableId: 't2' }).expect(200);
      const session = db.tableSession.rows.find((s: any) => s.tableId === 't2');
      expect(db.order.rows[0]).toMatchObject({
        tableId: 't2',
        sessionId: session.id,
        version: 1,
      });
    });

    it('a guest holding the order id can move it, without seeing staff data', async () => {
      await boot([order({ customer: { name: 'Asha' } })]);
      const res = await patch(
        '/orders/o1/table',
        { tableId: 't2' },
        true,
      ).expect(200);
      expect(res.text).not.toContain('Asha');
    });

    it.each(['t-other', 't-off', undefined])(
      'rejects table %s',
      async (tableId) => {
        await boot([order()]);
        await patch('/orders/o1/table', { tableId }).expect(400);
        expect(db.order.rows[0].tableId).toBe('t1');
      },
    );

    it.each(['Cancelled', 'Delivered'])(
      'a guest cannot move a %s order',
      async (status) => {
        await boot([order({ status })]);
        await patch('/orders/o1/table', { tableId: 't2' }, true).expect(400);
      },
    );
  });

  it('check-session rejects a table of another restaurant', async () => {
    await boot([]);
    await request(app.getHttpServer())
      .get('/orders/check-session?restaurantId=rest-1&tableId=t-other')
      .expect(400);
    expect(db.tableSession.rows).toHaveLength(1);
  });
});
