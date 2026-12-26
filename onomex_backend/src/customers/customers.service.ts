import { Injectable, BadRequestException } from '@nestjs/common';
import { normalizePhoneNumber } from '@onomex/shared';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class CustomersService {
  constructor(private prisma: PrismaService) {}

  private async resolveCountryCode(restaurantId?: string): Promise<string> {
    if (!restaurantId) return '+91';
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: { countryCode: true },
    });
    return restaurant?.countryCode || '+91';
  }

  async findByPhone(phone: string, restaurantId?: string) {
    const cc = await this.resolveCountryCode(restaurantId);
    const normalized = normalizePhoneNumber(phone, cc);
    if (!normalized) {
      throw new BadRequestException('Invalid phone number');
    }

    const customer = restaurantId
      ? await this.prisma.customer.findUnique({
          where: {
            restaurantId_phone: { restaurantId, phone: normalized },
          },
        })
      : await this.prisma.customer.findFirst({
          where: { phone: normalized },
        });

    return { customer: customer || null, phone: normalized };
  }

  async findAll(restaurantId?: string) {
    return this.prisma.customer.findMany({
      where: restaurantId ? { restaurantId } : undefined,
      orderBy: { createdAt: 'desc' },
    });
  }

  async register(phone: string, name: string, restaurantId?: string) {
    const cc = await this.resolveCountryCode(restaurantId);
    const normalized = normalizePhoneNumber(phone, cc);
    if (!normalized) {
      throw new BadRequestException('Invalid phone number');
    }

    if (restaurantId) {
      return this.prisma.customer.upsert({
        where: {
          restaurantId_phone: { restaurantId, phone: normalized },
        },
        update: { name },
        create: { restaurantId, phone: normalized, name },
      });
    }

    let customer = await this.prisma.customer.findFirst({
      where: { phone: normalized, restaurantId: null },
    });
    if (!customer) {
      customer = await this.prisma.customer.create({
        data: { phone: normalized, name },
      });
    }
    return customer;
  }
}
