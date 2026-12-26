import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { DeliveriesService } from './deliveries.service';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../events/events.gateway';

describe('DeliveriesService (RobotDispatch)', () => {
  let service: DeliveriesService;
  let prisma: any;
  let eventsGateway: { emitToRestaurant: jest.Mock };

  beforeEach(async () => {
    prisma = {
      robot: { findUnique: jest.fn(), update: jest.fn() },
      order: { findMany: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
      orderItem: { updateMany: jest.fn() },
      delivery: { create: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
      $transaction: jest.fn((cb: any) => cb(prisma)),
    };
    eventsGateway = { emitToRestaurant: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DeliveriesService,
        { provide: PrismaService, useValue: prisma },
        { provide: EventsGateway, useValue: eventsGateway },
      ],
    }).compile();

    service = module.get<DeliveriesService>(DeliveriesService);
  });

  it('rejects dispatch when robot is offline', async () => {
    prisma.robot.findUnique.mockResolvedValue({
      id: 'rob-1',
      restaurantId: 'rest-1',
      isOnline: false,
      mode: 'Automatic',
      status: 'Idle',
    });

    await expect(
      service.create({
        restaurantId: 'rest-1',
        robotId: 'rob-1',
        stops: [{ orderId: 'o1', tableId: 't1', cabinets: ['C1'], sequence: 1 }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects dispatch when order is not Ready', async () => {
    prisma.robot.findUnique.mockResolvedValue({
      id: 'rob-1',
      restaurantId: 'rest-1',
      isOnline: true,
      mode: 'Automatic',
      status: 'Idle',
      cabinets: [{ id: 'C1', status: 'Free' }],
    });
    prisma.order.findMany.mockResolvedValue([
      { id: 'o1', restaurantId: 'rest-1', status: 'Preparing' },
    ]);

    await expect(
      service.create({
        restaurantId: 'rest-1',
        robotId: 'rob-1',
        stops: [{ orderId: 'o1', tableId: 't1', cabinets: ['C1'], sequence: 1 }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('aborts InTransit dispatch, frees cabinets, and reverts undelivered orders to Ready', async () => {
    prisma.delivery.findUnique.mockResolvedValue({
      id: 'del-1',
      restaurantId: 'rest-1',
      outletId: 'outlet-1',
      robotId: 'rob-1',
      status: 'InTransit',
      stops: [
        { orderId: 'o1', tableId: 't1', cabinets: ['C1'], sequence: 1, status: 'Pending' },
      ],
    });
    prisma.robot.findUnique.mockResolvedValue({
      id: 'rob-1',
      cabinets: [{ id: 'C1', status: 'Occupied' }],
    });
    prisma.delivery.update.mockResolvedValue({
      id: 'del-1',
      restaurantId: 'rest-1',
      outletId: 'outlet-1',
      status: 'Cancelled',
    });

    const result = await service.cancel('del-1', 'ERROR');
    expect(result.status).toBe('Cancelled');
    expect(prisma.order.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['o1'] }, status: 'Assigned' },
      data: { status: 'Ready', version: { increment: 1 } },
    });
    expect(prisma.robot.update).toHaveBeenCalledWith({
      where: { id: 'rob-1' },
      data: {
        cabinets: [{ id: 'C1', status: 'Free' }],
        currentDeliveryId: null,
        status: 'Error',
      },
    });
  });
});
