import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { as, createHttpApp } from '../../test/support/http-app';
import { PrismaService } from '../prisma/prisma.service';
import { PrintersController } from './printers.controller';
import { PrintersService } from './printers.service';

describe('PrintersController order routes', () => {
  let app: INestApplication;
  let order: any;
  const staff = (restaurantId: string) =>
    as({ sub: 'u1', role: 'Cashier', restaurantId, permissions: [] });

  beforeEach(async () => {
    order = { id: 'o1', restaurantId: 'rest-1', kotPrinted: false };
    const prisma = {
      order: {
        findUnique: () => Promise.resolve(order),
        update: ({ data }: any) => Promise.resolve(Object.assign(order, data)),
      },
      printer: { findMany: () => Promise.resolve([]) },
    };
    app = await createHttpApp(
      [PrintersController],
      [PrintersService, { provide: PrismaService, useValue: prisma }],
    );
  });
  afterEach(() => app.close());

  const reprint = (r: string) =>
    request(app.getHttpServer()).post('/printers/reprint/o1').set(staff(r));
  const markPrinted = (r: string) =>
    request(app.getHttpServer())
      .patch('/printers/order/o1/mark-printed')
      .set(staff(r))
      .send({ printType: 'KOT' });

  it('cannot reprint another restaurant KOT', () => reprint('rest-2').expect(403));

  it('cannot mark another restaurant order as printed', async () => {
    await markPrinted('rest-2').expect(403);
    expect(order.kotPrinted).toBe(false);
  });

  it('works for the restaurant that owns the order', async () => {
    await reprint('rest-1').expect(201);
    await markPrinted('rest-1').expect(200);
    expect(order.kotPrinted).toBe(true);
  });
});
