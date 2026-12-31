import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { fakeTable } from '../../test/support/fake-table';
import { as, createHttpApp } from '../../test/support/http-app';
import { AuditService } from '../audit/audit.service';
import { EventsGateway } from '../events/events.gateway';
import { PrismaService } from '../prisma/prisma.service';
import { MenuController } from './menu.controller';
import { MenuService } from './menu.service';

describe('PATCH /menu/bulk', () => {
  let app: INestApplication;
  let menuItem: ReturnType<typeof fakeTable>;
  beforeEach(async () => {
    menuItem = fakeTable([{ id: 'm1', restaurantId: 'rest-1', price: 10 }]);
    app = await createHttpApp(
      [MenuController],
      [
        MenuService,
        {
          provide: PrismaService,
          useValue: {
            menuItem,
            $transaction: (ops: any[]) => Promise.all(ops),
          },
        },
        { provide: EventsGateway, useValue: {} },
        { provide: AuditService, useValue: {} },
        { provide: CACHE_MANAGER, useValue: {} },
      ],
    );
  });
  afterEach(() => app.close());
  const bulk = (data: any) =>
    request(app.getHttpServer())
      .patch('/menu/bulk')
      .set(as({ sub: 'u1', role: 'Owner', restaurantId: 'rest-1' }))
      .send([{ id: 'm1', data }]);

  it.each([{ restaurantId: 'rest-2' }, { price: -5 }])(
    'rejects %j',
    async (data) => {
      await bulk(data).expect(400);
      expect(menuItem.rows[0]).toEqual({
        id: 'm1',
        restaurantId: 'rest-1',
        price: 10,
      });
    },
  );

  it('updates prices', async () => {
    await bulk({ price: 12 }).expect(200);
    expect(menuItem.rows[0].price).toBe(12);
  });
});
