import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { fakeTable } from '../../test/support/fake-table';
import { as, createHttpApp } from '../../test/support/http-app';
import { EventsGateway } from '../events/events.gateway';
import { PrismaService } from '../prisma/prisma.service';
import { InventoryConsumptionService } from './inventory-consumption.service';
import { InventoryController } from './inventory.controller';
import { InventoryForecastService } from './inventory-forecast.service';
import { InventoryService } from './inventory.service';

const item = (over: any = {}) => ({
  id: 'i1',
  outletId: 'out-1',
  outlet: { id: 'out-1', restaurantId: 'rest-1' },
  ingredientId: 'ing-1',
  name: 'Rice',
  unit: 'kg',
  currentStock: 10,
  reservedStock: 0,
  costPerUnit: 50,
  reorderLevel: 0,
  ...over,
});

describe('InventoryConsumptionService', () => {
  const service = new InventoryConsumptionService();
  const order = (id: string, quantity: number) => ({
    id,
    restaurantId: 'rest-1',
    outletId: 'out-1',
    orderItems: [{ menuItemId: 'm1', name: 'Biryani', quantity }],
  });
  const db = (items: any[]): any => ({
    order: fakeTable([order('o1', 1), order('o2', 2)]),
    recipe: fakeTable([
      {
        menuItemId: 'm1',
        ingredients: [
          { ingredientId: 'ing-1', quantity: 1, ingredient: { name: 'Rice' } },
          {
            ingredientId: 'ing-2',
            quantity: 1,
            ingredient: { name: 'Saffron' },
          },
        ],
      },
    ]),
    inventoryItem: fakeTable(items),
    stockTransaction: fakeTable([]),
    auditLog: fakeTable([]),
    systemAlert: fakeTable([]),
  });

  it('an ingredient the outlet does not stock does not block the order', async () => {
    const tx = db([item()]);
    await service.reserveOrderInventory('o1', tx);
    expect(tx.inventoryItem.rows[0].reservedStock).toBe(1);
    await service.releaseOrderReservation('o1', tx);
    expect(tx.inventoryItem.rows[0].reservedStock).toBe(0);
    expect(tx.auditLog.rows[0]).toMatchObject({
      action: 'INVENTORY_ITEM_NOT_STOCKED',
    });
  });

  it('two orders entering the kitchen together both deduct stock', async () => {
    const tx = db([item({ reservedStock: 3 })]);
    await Promise.all([
      service.commitOrderInventory('o1', tx),
      service.commitOrderInventory('o2', tx),
    ]);
    expect(tx.inventoryItem.rows[0]).toMatchObject({
      currentStock: 7,
      reservedStock: 0,
    });
  });

  it('two orders cancelled together both release their reservation', async () => {
    const tx = db([item({ reservedStock: 5 })]);
    await Promise.all([
      service.releaseOrderReservation('o1', tx),
      service.releaseOrderReservation('o2', tx),
    ]);
    expect(tx.inventoryItem.rows[0].reservedStock).toBe(2);
  });

  it('reserved stock never drops below zero', async () => {
    const tx = db([item({ reservedStock: 1 })]);
    await service.releaseOrderReservation('o2', tx);
    expect(tx.inventoryItem.rows[0].reservedStock).toBe(0);
  });
});

describe('Inventory API', () => {
  let app: INestApplication;
  let db: any;
  const owner = as({ sub: 'u1', role: 'Owner', restaurantId: 'rest-1' });

  async function boot(items: any[], transactions: any[] = []) {
    db = {
      inventoryItem: fakeTable(items),
      stockTransaction: fakeTable(transactions),
      outlet: fakeTable([{ id: 'out-1', restaurantId: 'rest-1' }]),
    };
    db.$transaction = (arg: any) =>
      typeof arg === 'function' ? arg(db) : Promise.all(arg);
    app = await createHttpApp(
      [InventoryController],
      [
        InventoryService,
        { provide: PrismaService, useValue: db },
        { provide: EventsGateway, useValue: { emitToRestaurant: jest.fn() } },
        { provide: InventoryForecastService, useValue: {} },
      ],
    );
  }
  afterEach(() => app.close());

  const post = (path: string, body: any) =>
    request(app.getHttpServer())
      .post(`/inventory${path}`)
      .set(owner)
      .send(body);
  const patch = (path: string, body: any) =>
    request(app.getHttpServer())
      .patch(`/inventory${path}`)
      .set(owner)
      .send(body);

  it('simultaneous stock-in and wastage are both counted', async () => {
    await boot([item()]);
    await Promise.all([
      post('/items/i1/stock-in', { quantity: 5 }).expect(201),
      post('/items/i1/adjust', { type: 'Wastage', quantity: 2 }).expect(201),
    ]);
    expect(db.inventoryItem.rows[0].currentStock).toBe(13);
  });

  it('stock-in averages the unit cost by quantity', async () => {
    await boot([item({ currentStock: 10, costPerUnit: 50 })]);
    const res = await post('/items/i1/stock-in', {
      quantity: 10,
      costPerUnit: 100,
    }).expect(201);
    expect(res.body).toMatchObject({ currentStock: 20, costPerUnit: 75 });
  });

  it.each([
    [14, 4],
    [6, 4],
    [0, 10],
  ])(
    'a stock count of %d sets the stock and logs the difference',
    async (countedStock, quantity) => {
      await boot([item()]);
      const res = await post('/items/i1/adjust', {
        type: 'Correction',
        countedStock,
      }).expect(201);
      expect(res.body.currentStock).toBe(countedStock);
      expect(db.stockTransaction.rows[0]).toMatchObject({
        type: 'Correction',
        quantity,
      });
    },
  );

  it.each([
    [{ type: 'Wastage', countedStock: 4 }],
    [{ type: 'Correction' }],
    [{ type: 'Gift', quantity: 1 }],
    [{ type: 'Gift', countedStock: 1 }],
    [{ type: 'Correction', countedStock: -1 }],
  ])('rejects adjustment %j', async (body) => {
    await boot([item()]);
    await post('/items/i1/adjust', body).expect(400);
  });

  it('an item with stock history is kept, with a clear reason', async () => {
    await boot([item()], [{ id: 'tx1', inventoryItemId: 'i1' }]);
    const res = await request(app.getHttpServer())
      .delete('/inventory/items/i1')
      .set(owner)
      .expect(409);
    expect(res.body.message).toMatch(/stock history/i);
    expect(db.inventoryItem.rows).toHaveLength(1);
  });

  it('an item without history can be deleted', async () => {
    await boot([item()]);
    await request(app.getHttpServer())
      .delete('/inventory/items/i1')
      .set(owner)
      .expect(200);
    expect(db.inventoryItem.rows).toHaveLength(0);
  });

  it.each([{ outletId: 'out-2' }, { currentStock: 999 }, { reorderLevel: -1 }])(
    'edit rejects %j',
    async (data) => {
      await boot([item()]);
      await patch('/items/i1', data).expect(400);
      await patch('/items/bulk?outletId=out-1', [{ id: 'i1', data }]).expect(
        400,
      );
    },
  );

  it('edit and bulk edit accept item details', async () => {
    await boot([item()]);
    await patch('/items/i1', { reorderLevel: 4 }).expect(200);
    await patch('/items/bulk?outletId=out-1', [
      { id: 'i1', data: { costPerUnit: 9 } },
    ]).expect(200);
    expect(db.inventoryItem.rows[0]).toMatchObject({
      reorderLevel: 4,
      costPerUnit: 9,
    });
  });
});
