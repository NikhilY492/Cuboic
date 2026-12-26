import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Optional,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { SocketEvents } from '@onomex/shared';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../events/events.gateway';
import { CreateDeliveryDto } from './dto/create-delivery.dto';

@Injectable()
export class DeliveriesService {
  constructor(
    private prisma: PrismaService,
    private readonly eventsGateway: EventsGateway,
    @Optional() private readonly eventEmitter?: EventEmitter2,
  ) {}

  async findById(id: string) {
    const delivery = await this.prisma.delivery.findUnique({ where: { id } });
    if (!delivery) throw new NotFoundException('Delivery not found');
    return delivery;
  }

  async create(dto: CreateDeliveryDto & { restaurantId: string }) {
    const allCabinets = dto.stops.flatMap((s) => s.cabinets);
    const unique = new Set(allCabinets);
    if (unique.size !== allCabinets.length) {
      throw new ConflictException('Duplicate cabinet IDs');
    }

    const orderIds = dto.stops.map((s) => s.orderId);

    const delivery = await this.prisma.$transaction(async (tx) => {
      const robot = await tx.robot.findUnique({
        where: { id: dto.robotId },
      });
      if (!robot || robot.restaurantId !== dto.restaurantId) {
        throw new NotFoundException('Robot not found');
      }
      if (!robot.isOnline) {
        throw new BadRequestException('Robot is offline');
      }
      if (robot.mode !== 'Automatic') {
        throw new BadRequestException(
          `Robot must be in Automatic mode (current: ${robot.mode})`,
        );
      }
      if (robot.status !== 'Idle') {
        throw new BadRequestException(
          `Robot is not idle (current: ${robot.status})`,
        );
      }

      const orders = await tx.order.findMany({
        where: {
          id: { in: orderIds },
          restaurantId: dto.restaurantId,
        },
      });
      if (orders.length !== orderIds.length) {
        throw new NotFoundException('One or more orders not found');
      }
      for (const order of orders) {
        if (order.status !== 'Ready') {
          throw new BadRequestException(
            `Order ${order.id} must be Ready before RobotDispatch (current: ${order.status})`,
          );
        }
      }

      const cabinets = (robot.cabinets as Array<{ id: string; status: string }>) || [];
      for (const cabId of allCabinets) {
        const cab = cabinets.find((c) => c.id === cabId);
        if (!cab) {
          throw new BadRequestException(
            `Cabinet ${cabId} not found on robot`,
          );
        }
        if (cab.status === 'Occupied') {
          throw new ConflictException(`Cabinet ${cabId} is occupied`);
        }
      }

      const updatedCabinets = cabinets.map((cab) => ({
        ...cab,
        status: allCabinets.includes(cab.id) ? 'Occupied' : cab.status,
      }));

      await tx.robot.update({
        where: { id: dto.robotId },
        data: { status: 'Assigned', cabinets: updatedCabinets },
      });

      await tx.order.updateMany({
        where: { id: { in: orderIds } },
        data: { status: 'Assigned', version: { increment: 1 } },
      });

      const resolvedOutletId =
        dto.outletId ?? robot.outletId ?? orders[0]?.outletId ?? null;

      const created = await tx.delivery.create({
        data: {
          restaurantId: dto.restaurantId,
          outletId: resolvedOutletId,
          robotId: dto.robotId,
          stops: dto.stops.map((s) => ({
            orderId: s.orderId,
            tableId: s.tableId,
            cabinets: s.cabinets,
            sequence: s.sequence,
            status: 'Pending',
          })),
        },
      });

      await tx.robot.update({
        where: { id: dto.robotId },
        data: {
          status: 'Delivering',
          currentDeliveryId: created.id,
        },
      });

      return created;
    });

    this.eventsGateway.emitToRestaurant(
      dto.restaurantId,
      SocketEvents.DeliveryStarted,
      delivery,
      delivery.outletId,
    );
    this.eventEmitter?.emit('delivery.started', delivery);
    return delivery;
  }

  findActive(restaurantId: string, outletId?: string) {
    return this.prisma.delivery.findMany({
      where: {
        restaurantId,
        ...(outletId ? { outletId } : {}),
        status: 'InTransit',
      },
    });
  }

  findAll(restaurantId: string, outletId?: string) {
    return this.prisma.delivery.findMany({
      where: {
        restaurantId,
        ...(outletId ? { outletId } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async confirmStop(deliveryId: string, stopIndex: number) {
    const updated = await this.prisma.$transaction(async (tx) => {
      const delivery = await tx.delivery.findUnique({
        where: { id: deliveryId },
      });
      if (!delivery) throw new NotFoundException('Delivery not found');
      if (delivery.status !== 'InTransit') {
        throw new BadRequestException(
          `Delivery is not InTransit (current: ${delivery.status})`,
        );
      }

      const stops = delivery.stops as Array<{
        orderId: string;
        tableId: string;
        cabinets: string[];
        sequence: number;
        status: string;
        deliveredAt?: string;
      }>;

      const stop = stops[stopIndex];
      if (!stop) throw new NotFoundException('Stop not found');
      if (stop.status === 'Delivered') {
        throw new BadRequestException('Stop already confirmed');
      }

      stops[stopIndex] = {
        ...stop,
        status: 'Delivered',
        deliveredAt: new Date().toISOString(),
      };

      await tx.orderItem.updateMany({
        where: { orderId: stop.orderId },
        data: { isDelivered: true },
      });

      await tx.order.update({
        where: { id: stop.orderId },
        data: { status: 'Delivered', version: { increment: 1 } },
      });

      const robot = await tx.robot.findUnique({
        where: { id: delivery.robotId },
      });

      const allDone = stops.every(
        (s) => s.status === 'Delivered' || s.status === 'Cancelled',
      );
      const newDeliveryStatus = allDone ? 'Completed' : 'InTransit';

      if (robot) {
        const cabs = (robot.cabinets as Array<{ id: string; status: string }>) || [];
        const updatedCabs = cabs.map((c) => ({
          ...c,
          status: stop.cabinets.includes(c.id) ? 'Free' : c.status,
        }));

        await tx.robot.update({
          where: { id: delivery.robotId },
          data: {
            cabinets: updatedCabs,
            ...(allDone
              ? { status: 'Returning', currentDeliveryId: null }
              : {}),
          },
        });
      }

      return tx.delivery.update({
        where: { id: deliveryId },
        data: { stops, status: newDeliveryStatus },
      });
    });

    this.eventsGateway.emitToRestaurant(
      updated.restaurantId,
      SocketEvents.DeliveryUpdated,
      updated,
      updated.outletId,
    );
    return updated;
  }

  async completeReturn(deliveryId: string) {
    const delivery = await this.findById(deliveryId);
    await this.prisma.robot.update({
      where: { id: delivery.robotId },
      data: { status: 'Idle', currentDeliveryId: null },
    });
    return { success: true, robotId: delivery.robotId, status: 'Idle' };
  }

  async cancel(deliveryId: string, reason?: string) {
    const cancelled = await this.prisma.$transaction(async (tx) => {
      const delivery = await tx.delivery.findUnique({
        where: { id: deliveryId },
      });
      if (!delivery) throw new NotFoundException('Delivery not found');
      if (delivery.status !== 'InTransit') {
        throw new BadRequestException(
          `Cannot cancel delivery in status ${delivery.status}`,
        );
      }

      const stops = delivery.stops as Array<{
        orderId: string;
        tableId: string;
        cabinets: string[];
        sequence: number;
        status: string;
      }>;

      const undeliveredOrderIds: string[] = [];
      const freedCabinets = new Set<string>();

      const nextStops = stops.map((s) => {
        if (s.status === 'Pending') {
          undeliveredOrderIds.push(s.orderId);
          (s.cabinets || []).forEach((c) => freedCabinets.add(c));
          return { ...s, status: 'Cancelled' };
        }
        return s;
      });

      if (undeliveredOrderIds.length > 0) {
        await tx.order.updateMany({
          where: {
            id: { in: undeliveredOrderIds },
            status: 'Assigned',
          },
          data: { status: 'Ready', version: { increment: 1 } },
        });
      }

      const robot = await tx.robot.findUnique({
        where: { id: delivery.robotId },
      });
      if (robot) {
        const cabs = (robot.cabinets as Array<{ id: string; status: string }>) || [];
        const updatedCabs = cabs.map((c) => ({
          ...c,
          status: freedCabinets.has(c.id) ? 'Free' : c.status,
        }));
        await tx.robot.update({
          where: { id: robot.id },
          data: {
            cabinets: updatedCabs,
            currentDeliveryId: null,
            status: reason === 'ERROR' ? 'Error' : 'Idle',
          },
        });
      }

      return tx.delivery.update({
        where: { id: deliveryId },
        data: {
          stops: nextStops,
          status: 'Cancelled',
        },
      });
    });

    this.eventsGateway.emitToRestaurant(
      cancelled.restaurantId,
      SocketEvents.DeliveryCancelled,
      cancelled,
      cancelled.outletId,
    );
    this.eventEmitter?.emit('delivery.cancelled', {
      delivery: cancelled,
      reason: reason ?? 'CANCELLED',
    });
    return cancelled;
  }
}
