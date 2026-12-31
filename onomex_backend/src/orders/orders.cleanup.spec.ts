import { Test } from '@nestjs/testing';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { matchesWhere } from '../../test/support/prisma-where';
import { AuditService } from '../audit/audit.service';
import { EventsGateway } from '../events/events.gateway';
import { InventoryConsumptionService } from '../inventory/inventory-consumption.service';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from '../users/users.service';
import { OrdersService } from './orders.service';

describe('OrdersService.cleanupStaleOrders', () => {
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000);

  let expireSessions: jest.Mock;

  async function run(
    seed: any[],
    beforeDelete?: (orders: any[]) => void,
    release: (id: string) => Promise<void> = () => Promise.resolve(),
  ) {
    expireSessions = jest.fn().mockResolvedValue({ count: 0 });
    let orders = seed.map((o) => ({ status: 'Pending', outletId: null, ...o }));
    const find = (where: any) => orders.filter((o) => matchesWhere(o, where));
    const prisma: any = {
      order: {
        findMany: ({ where }: any) => Promise.resolve([...find(where)]),
        findFirst: ({ where }: any) => Promise.resolve(find(where)[0] ?? null),
        delete: ({ where }: any) => {
          orders = orders.filter((o) => !matchesWhere(o, where));
          return Promise.resolve();
        },
      },
      payment: {
        deleteMany: ({ where }: any) => {
          for (const o of orders) if (o.id === where.orderId) o.payment = null;
          return Promise.resolve({ count: 1 });
        },
      },
      platformFee: { deleteMany: () => Promise.resolve({ count: 0 }) },
      tableSession: { updateMany: expireSessions },
      $transaction: (cb: any) => {
        beforeDelete?.(orders);
        return cb(prisma);
      },
    };
    const module = await Test.createTestingModule({
      providers: [
        OrdersService,
        { provide: PrismaService, useValue: prisma },
        { provide: EventsGateway, useValue: {} },
        {
          provide: InventoryConsumptionService,
          useValue: { releaseOrderReservation: release },
        },
        { provide: AuditService, useValue: {} },
        { provide: UsersService, useValue: {} },
        { provide: EventEmitter2, useValue: {} },
      ],
    }).compile();
    await module.get(OrdersService).cleanupStaleOrders();
    return orders;
  }

  it.each(['Paid', 'Refunded'])(
    'keeps a stale %s order and its payment',
    async (status) => {
      const left = await run([
        { id: 'o1', createdAt: hoursAgo(9), payment: { status } },
      ]);
      expect(left).toMatchObject([{ id: 'o1', payment: { status } }]);
    },
  );

  it('keeps an order that is paid while cleanup is running', async () => {
    const left = await run(
      [{ id: 'o1', createdAt: hoursAgo(9), payment: { status: 'Pending' } }],
      (orders) => (orders[0].payment.status = 'Paid'),
    );
    expect(left).toMatchObject([{ id: 'o1', payment: { status: 'Paid' } }]);
  });

  it('still deletes stale unpaid orders only', async () => {
    const left = await run([
      { id: 'unpaid', createdAt: hoursAgo(9), payment: { status: 'Pending' } },
      { id: 'failed', createdAt: hoursAgo(9), payment: { status: 'Failed' } },
      { id: 'no-payment', createdAt: hoursAgo(9), payment: null },
      { id: 'recent', createdAt: hoursAgo(1), payment: { status: 'Pending' } },
    ]);
    expect(left.map((o) => o.id)).toEqual(['recent']);
  });

  it('one failing order does not stop the rest or session expiry', async () => {
    const stale = (id: string) => ({
      id,
      outletId: 'out-1',
      createdAt: hoursAgo(9),
      payment: { status: 'Pending' },
    });
    const left = await run([stale('bad'), stale('good')], undefined, (id) =>
      id === 'bad' ? Promise.reject(new Error('broken')) : Promise.resolve(),
    );
    expect(left.map((o) => o.id)).toEqual(['bad']);
    expect(expireSessions).toHaveBeenCalled();
  });
});
