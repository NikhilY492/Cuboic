import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { as, createHttpApp } from '../../test/support/http-app';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from '../users/users.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

describe('PATCH /auth/profile', () => {
  let app: INestApplication;
  let row: Record<string, unknown>;
  const waiter = { sub: 'u1', role: 'Waiter', restaurantId: 'rest-1' };

  beforeEach(async () => {
    row = { id: 'u1', role: 'Waiter', restaurantId: 'rest-1' };
    const prisma = {
      user: {
        update: jest.fn(({ data }) => Promise.resolve(Object.assign(row, data))),
      },
    };
    app = await createHttpApp(
      [AuthController],
      [
        UsersService,
        { provide: PrismaService, useValue: prisma },
        { provide: AuthService, useValue: {} },
      ],
    );
  });
  afterEach(() => app.close());

  it.each([{ role: 'Admin' }, { restaurantId: 'rest-2' }, { password_hash: 'x' }])(
    'rejects %j and leaves the account unchanged',
    async (body) => {
      await request(app.getHttpServer())
        .patch('/auth/profile')
        .set(as(waiter))
        .send(body)
        .expect(400);
      expect(row).toEqual({ id: 'u1', role: 'Waiter', restaurantId: 'rest-1' });
    },
  );

  it('still updates contact details', async () => {
    await request(app.getHttpServer())
      .patch('/auth/profile')
      .set(as(waiter))
      .send({ email: 'a@b.co', phone: '123' })
      .expect(200);
    expect(row).toMatchObject({ email: 'a@b.co', phone: '123', role: 'Waiter' });
  });
});
