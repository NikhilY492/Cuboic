import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const FEE_THRESHOLD = 100;
const FEE_AMOUNT = 5;

@Injectable()
export class PlatformFeesService {
  constructor(private prisma: PrismaService) {}

  async createIfEligible(
    restaurantId: string,
    orderId: string,
    orderTotal: number,
    outletId?: string | null,
  ) {
    if (orderTotal <= FEE_THRESHOLD) return null;

    return this.prisma.platformFee.upsert({
      where: { orderId },
      update: { isVoided: false, amount: FEE_AMOUNT },
      create: {
        restaurantId,
        outletId: outletId ?? null,
        orderId,
        amount: FEE_AMOUNT,
      },
    });
  }

  findAll(restaurantId: string) {
    return this.prisma.platformFee.findMany({
      where: { restaurantId, isVoided: false },
      include: {
        order: { select: { id: true, total: true, createdAt: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getSummary(restaurantId: string) {
    const fees = await this.prisma.platformFee.findMany({
      where: { restaurantId, isVoided: false },
      select: { amount: true, isPaid: true },
    });

    const totalOwed = fees
      .filter((f) => !f.isPaid)
      .reduce((s, f) => s + f.amount, 0);
    const totalPaid = fees
      .filter((f) => f.isPaid)
      .reduce((s, f) => s + f.amount, 0);
    const unpaidCount = fees.filter((f) => !f.isPaid).length;

    return { totalOwed, totalPaid, unpaidCount };
  }

  async findById(id: string) {
    const fee = await this.prisma.platformFee.findUnique({ where: { id } });
    if (!fee) throw new NotFoundException('Platform fee not found');
    return fee;
  }

  async markAsPaid(feeId: string) {
    return this.prisma.platformFee.update({
      where: { id: feeId },
      data: { isPaid: true },
    });
  }
}
