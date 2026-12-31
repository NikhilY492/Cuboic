import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { as, createHttpApp } from '../../test/support/http-app';
import { PrismaService } from '../prisma/prisma.service';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

const manager = {
  sub: 'mgr',
  role: 'Manager',
  restaurantId: 'rest-1',
  permissions: ['ManageStaff'],
};
const owner = { sub: 'own', role: 'Owner', restaurantId: 'rest-1' };
const admin = { sub: 'adm', role: 'Admin', restaurantId: 'rest-1' };

describe('UsersController', () => {
  let app: INestApplication;
  let users: Record<string, any>;

  beforeEach(async () => {
    const make = (id: string, role: string) => ({
      id,
      user_id: id,
      role,
      restaurantId: 'rest-1',
      outletId: null,
      password_hash: 'HASH',
    });
    users = {
      w1: make('w1', 'Waiter'),
      own: make('own', 'Owner'),
      adm: make('adm', 'Admin'),
    };
    const outlets: Record<string, any> = {
      'out-1': { id: 'out-1', restaurantId: 'rest-1' },
      'out-2': { id: 'out-2', restaurantId: 'rest-2' },
    };
    const pick = (row: any, select?: any) =>
      select
        ? Object.fromEntries(Object.keys(select).map((k) => [k, row[k]]))
        : { ...row };
    const prisma = {
      user: {
        findUnique: ({ where }: any) =>
          Promise.resolve(users[where.id ?? where.user_id] ?? null),
        create: ({ data }: any) => {
          users[data.user_id] = { id: data.user_id, ...data };
          return Promise.resolve({ ...users[data.user_id] });
        },
        update: ({ where, data, select }: any) =>
          Promise.resolve(pick(Object.assign(users[where.id], data), select)),
        delete: ({ where, select }: any) => {
          const row = users[where.id];
          delete users[where.id];
          return Promise.resolve(pick(row, select));
        },
      },
      outlet: {
        findUnique: ({ where }: any) =>
          Promise.resolve(outlets[where.id] ?? null),
      },
    };
    app = await createHttpApp(
      [UsersController],
      [UsersService, { provide: PrismaService, useValue: prisma }],
    );
  });
  afterEach(() => app.close());

  const create = (actor: any, extra: any) =>
    request(app.getHttpServer())
      .post('/users')
      .set(as(actor))
      .send({ name: 'N', userId: 'new', password: 'Str0ng!pass', ...extra });
  const update = (actor: any, id: string, body: any) =>
    request(app.getHttpServer()).patch(`/users/${id}`).set(as(actor)).send(body);

  it.each([
    ['Manager', manager, 'Admin'],
    ['Owner', owner, 'Admin'],
    ['Manager', manager, 'Owner'],
  ])('%s cannot create a higher role', async (_l, actor, role) => {
    await create(actor, { role }).expect(403);
    expect(users.new).toBeUndefined();
  });

  it.each([
    ['Manager', manager, 'Admin'],
    ['Owner', owner, 'Admin'],
    ['Manager', manager, 'Owner'],
  ])('%s cannot promote staff to a higher role', async (_l, actor, role) => {
    await update(actor, 'w1', { role }).expect(403);
    expect(users.w1.role).toBe('Waiter');
  });

  it('Manager cannot reset the Owner password', async () => {
    await update(manager, 'own', { password: 'Str0ng!pass' }).expect(403);
    expect(users.own.password_hash).toBe('HASH');
  });

  it('Manager cannot delete the Owner', async () => {
    await request(app.getHttpServer())
      .delete('/users/own')
      .set(as(manager))
      .expect(403);
    expect(users.own).toBeDefined();
  });

  it('Owner cannot modify a platform Admin', async () => {
    await update(owner, 'adm', { name: 'X' }).expect(403);
  });

  it.each([{ restaurantId: 'rest-2' }, { restaurantId: null }, { outletId: 'out-2' }])(
    'staff cannot be moved to another restaurant with %j',
    async (body) => {
      await update(owner, 'w1', body).expect(403);
      expect(users.w1).toMatchObject({ restaurantId: 'rest-1', outletId: null });
    },
  );

  it('staff cannot be created in another restaurant outlet', async () => {
    await create(owner, { role: 'Waiter', outletId: 'out-2' }).expect(403);
  });

  it('allows normal staff management', async () => {
    await create(manager, { role: 'Waiter', outletId: 'out-1' }).expect(201);
    await update(manager, 'w1', { role: 'Cashier', restaurantId: 'rest-1' }).expect(200);
    await create(owner, { role: 'Owner', userId: 'own2' }).expect(201);
    await create(admin, { role: 'Admin', userId: 'adm2' }).expect(201);
    expect(users.w1.role).toBe('Cashier');
  });

  it('does not return the password hash when deleting a user', async () => {
    const res = await request(app.getHttpServer())
      .delete('/users/w1')
      .set(as(owner))
      .expect(200);
    expect(res.body.id).toBe('w1');
    expect(JSON.stringify(res.body)).not.toContain('HASH');
  });
});
