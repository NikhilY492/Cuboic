import { INestApplication } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import request from 'supertest';
import { as, createHttpApp } from '../../test/support/http-app';
import { matchesWhere } from '../../test/support/prisma-where';
import { AuditService } from '../audit/audit.service';
import { EventsGateway } from '../events/events.gateway';
import { InventoryConsumptionService } from '../inventory/inventory-consumption.service';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from '../users/users.service';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';

const staff = (restaurantId: string) => ({
  sub: 'u1',
  role: 'Manager',
  restaurantId,
  permissions: ['ModifyOrders'],
});

describe('OrdersController access', () => {
  let app: INestApplication;
  let orders: any[];
  let sessions: any[];

  beforeEach(async () => {
    const order = (id: string, restaurantId: string) => ({
      id,
      restaurantId,
      outletId: null,
      sessionId: null,
      tableId: 't1',
      status: 'Pending',
      version: 0,
      total: 10,
      createdAt: new Date(),
      orderItems: [],
      payment: { status: 'Pending' },
      customer: { id: 'c1', name: 'Asha', phone: '+919999999999' },
    });
    orders = [order('order-one-aaaa', 'rest-1'), order('order-two-bbbb', 'rest-2')];
    sessions = [{ id: 's1', restaurantId: 'rest-1', status: 'Active' }];
    const table = (rows: () => any[]) => ({
      findUnique: ({ where }: any) =>
        Promise.resolve(rows().find((r) => matchesWhere(r, where)) ?? null),
      findFirst: ({ where }: any) =>
        Promise.resolve(rows().find((r) => matchesWhere(r, where)) ?? null),
      findMany: ({ where }: any) =>
        Promise.resolve(rows().filter((r) => matchesWhere(r, where))),
      update: ({ where, data }: any) => {
        const row = rows().find((r) => matchesWhere(r, where));
        const { version: _version, ...rest } = data;
        return Promise.resolve(Object.assign(row, rest));
      },
    });
    const prisma: any = {
      order: table(() => orders),
      tableSession: table(() => sessions),
      platformFee: { updateMany: () => Promise.resolve({ count: 0 }) },
      $transaction: (cb: any) => cb(prisma),
    };
    app = await createHttpApp(
      [OrdersController],
      [
        OrdersService,
        { provide: PrismaService, useValue: prisma },
        { provide: EventsGateway, useValue: { emitToRestaurant: jest.fn() } },
        { provide: InventoryConsumptionService, useValue: {} },
        { provide: AuditService, useValue: { logAction: jest.fn() } },
        { provide: UsersService, useValue: {} },
        { provide: EventEmitter2, useValue: { emit: jest.fn() } },
      ],
    );
  });
  afterEach(() => app.close());

  const get = (path: string, user?: any) => {
    const req = request(app.getHttpServer()).get(path);
    return user ? req.set(as(user)) : req;
  };

  it.each(['a', 'aaaa', '%23AAAA'])(
    'guests cannot look up an order by partial id %s',
    (id) => get(`/orders/${id}`).expect(404),
  );

  it('guests can open an order by full id, without customer details', async () => {
    const res = await get('/orders/order-one-aaaa').expect(200);
    expect(res.body.id).toBe('order-one-aaaa');
    expect(JSON.stringify(res.body)).not.toContain('Asha');
    expect(JSON.stringify(res.body)).not.toContain('+919999999999');
  });

  it('guest cancel response has no customer details', async () => {
    const res = await request(app.getHttpServer())
      .patch('/orders/order-one-aaaa/cancel')
      .expect(200);
    expect(res.body.status).toBe('Cancelled');
    expect(JSON.stringify(res.body)).not.toContain('Asha');
  });

  it('staff can look up their own order by short bill number', async () => {
    const res = await get('/orders/AAAA', staff('rest-1')).expect(200);
    expect(res.body).toMatchObject({
      id: 'order-one-aaaa',
      customer: { name: 'Asha' },
    });
  });

  it('staff short lookup never reaches another restaurant', () =>
    get('/orders/bbbb', staff('rest-1')).expect(404));

  it('staff cannot close another restaurant session', async () => {
    await request(app.getHttpServer())
      .patch('/orders/session/s1/close')
      .set(as(staff('rest-2')))
      .expect(403);
    expect(sessions[0].status).toBe('Active');
  });

  it('staff can close their own session', async () => {
    await request(app.getHttpServer())
      .patch('/orders/session/s1/close')
      .set(as(staff('rest-1')))
      .expect(200);
    expect(sessions[0].status).toBe('Closed');
  });

  it('staff cannot merge another restaurant orders', () =>
    request(app.getHttpServer())
      .post('/orders/merge')
      .set(as(staff('rest-1')))
      .send({ targetOrderId: 'order-two-bbbb', sourceOrderIds: ['x'] })
      .expect(403));

  it('lets staff merge attempts on their own orders reach the service', () =>
    request(app.getHttpServer())
      .post('/orders/merge')
      .set(as(staff('rest-1')))
      .send({ targetOrderId: 'order-one-aaaa', sourceOrderIds: ['x'] })
      .expect(400, /No valid source orders/));
});
