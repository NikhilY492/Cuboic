import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { businessDayRange } from '../common/day-range';

@Injectable()
export class PaymentsService {
  constructor(private prisma: PrismaService) {}

  findAll(restaurantId: string, from?: string, to?: string, outletId?: string) {
    return this.prisma.payment.findMany({
      where: {
        order: {
          restaurantId,
          ...(outletId ? { outletId } : {}),
        },
        ...(from || to
          ? {
              createdAt: {
                ...(from ? { gte: new Date(from) } : {}),
                ...(to ? { lte: new Date(to) } : {}),
              },
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: { order: true },
    });
  }

  async getSummary(restaurantId: string, outletId?: string) {
    const { start, end } = await businessDayRange(
      this.prisma,
      restaurantId,
      outletId,
    );

    const todayPayments = await this.prisma.payment.findMany({
      where: {
        order: {
          restaurantId,
          ...(outletId ? { outletId } : {}),
        },
        status: 'Paid',
        createdAt: { gte: start, lt: end },
      },
    });

    const total_revenue = todayPayments.reduce((sum, p) => sum + p.amount, 0);
    return { order_count: todayPayments.length, total_revenue };
  }
}
