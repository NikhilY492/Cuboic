import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { as, createHttpApp } from '../../test/support/http-app';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';

describe('Stripe secret key in settings', () => {
  let app: INestApplication;
  let settings: any;
  const path = '/settings/restaurant/rest-1';
  const owner = as({ sub: 'u1', role: 'Owner', restaurantId: 'rest-1' });

  beforeEach(async () => {
    settings = {
      paymentSettings: { acceptCash: true, stripeSecretKey: 'sk_stored' },
    };
    const prisma = {
      restaurant: {
        findUnique: () => Promise.resolve({ id: 'rest-1', settings }),
      },
      restaurantSettings: {
        findUnique: () => Promise.resolve(settings),
        upsert: ({ update }: any) =>
          Promise.resolve(Object.assign(settings, update)),
      },
    };
    app = await createHttpApp(
      [SettingsController],
      [SettingsService, { provide: PrismaService, useValue: prisma }],
    );
  });
  afterEach(() => app.close());

  const save = (paymentSettings: any) =>
    request(app.getHttpServer())
      .patch(path)
      .set(owner)
      .send({ config: { paymentSettings } })
      .expect(200);

  it('GET reports that a key is saved without returning it', async () => {
    const res = await request(app.getHttpServer())
      .get(path)
      .set(owner)
      .expect(200);
    expect(res.text).not.toContain('sk_stored');
    expect(res.body.settings.paymentSettings).toEqual({
      acceptCash: true,
      hasStripeSecretKey: true,
    });
  });

  it('PATCH stores a new key without echoing it', async () => {
    const res = await save({ acceptCash: true, stripeSecretKey: 'sk_new' });
    expect(res.text).not.toContain('sk_new');
    expect(settings.paymentSettings.stripeSecretKey).toBe('sk_new');
  });

  it.each([
    { acceptCash: false, hasStripeSecretKey: true },
    { acceptCash: false, stripeSecretKey: '' },
  ])('PATCH %j keeps the stored key', async (body) => {
    await save(body);
    expect(settings.paymentSettings).toEqual({
      acceptCash: false,
      stripeSecretKey: 'sk_stored',
    });
  });

  it('PATCH with null removes the stored key', async () => {
    await save({ acceptCash: true, stripeSecretKey: null });
    expect(settings.paymentSettings).toEqual({ acceptCash: true });
  });
});

describe('Outlet settings', () => {
  let app: INestApplication;
  let outlet: any;
  beforeEach(async () => {
    outlet = { id: 'out-1', restaurantId: 'rest-1', name: 'Main' };
    const prisma = {
      outlet: {
        findUnique: () => Promise.resolve(outlet),
        update: ({ data }: any) => Promise.resolve(Object.assign(outlet, data)),
      },
    };
    app = await createHttpApp(
      [SettingsController],
      [SettingsService, { provide: PrismaService, useValue: prisma }],
    );
  });
  afterEach(() => app.close());
  const save = (body: any) =>
    request(app.getHttpServer())
      .patch('/settings/outlet/out-1')
      .set(as({ sub: 'u1', role: 'Owner', restaurantId: 'rest-1' }))
      .send(body);

  it.each([
    { restaurantId: 'rest-2' },
    { timezone: 'Mars/Base' },
    { is_active: 'no' },
  ])('rejects %j', async (body) => {
    await save(body).expect(400);
    expect(outlet).toEqual({
      id: 'out-1',
      restaurantId: 'rest-1',
      name: 'Main',
    });
  });

  it('saves what the outlet form sends', async () => {
    const form = {
      name: 'New',
      address: '',
      contactNumber: '',
      managerId: '',
      is_active: false,
      timezone: 'Asia/Dubai',
    };
    await save(form).expect(200);
    expect(outlet).toMatchObject(form);
  });
});
