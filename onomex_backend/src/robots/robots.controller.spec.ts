import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { as, createHttpApp } from '../../test/support/http-app';
import { AdminService } from '../admin/admin.service';
import { PrismaService } from '../prisma/prisma.service';
import { RobotsController } from './robots.controller';
import { RobotsService } from './robots.service';

describe('robot secretKey exposure', () => {
  const robot = {
    id: 'r1',
    name: 'CuboBot',
    restaurantId: 'rest-1',
    secretKey: 'TOP-SECRET',
  };
  const prisma: any = {
    robot: {
      findMany: () => Promise.resolve([{ ...robot }]),
      findUnique: () => Promise.resolve({ ...robot }),
      update: () => Promise.resolve({ ...robot }),
    },
  };
  let app: INestApplication;

  beforeAll(async () => {
    app = await createHttpApp(
      [RobotsController],
      [RobotsService, { provide: PrismaService, useValue: prisma }],
    );
  });
  afterAll(() => app.close());

  it.each([
    ['get', '/robots'],
    ['get', '/robots/r1'],
    ['patch', '/robots/r1/complete-return'],
  ] as const)('%s %s omits secretKey', async (method, path) => {
    const res = await request(app.getHttpServer())
      [method](path)
      .set(as({ sub: 'u1', role: 'Owner', restaurantId: 'rest-1' }))
      .expect(200);
    expect(res.text).toContain('CuboBot');
    expect(res.text).not.toContain('TOP-SECRET');
  });

  it('admin robot list omits secretKey', async () => {
    const robots = await new AdminService(prisma).getRobots();
    expect(robots[0].name).toBe('CuboBot');
    expect(JSON.stringify(robots)).not.toContain('TOP-SECRET');
  });
});
