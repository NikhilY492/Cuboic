import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateOutletDto } from './dto/create-outlet.dto';

@Injectable()
export class OutletsService {
  constructor(private prisma: PrismaService) {}

  create(dto: CreateOutletDto & { restaurantId: string }) {
    return this.prisma.outlet.create({
      data: {
        restaurantId: dto.restaurantId,
        name: dto.name,
        address: dto.address,
        contactNumber: dto.contactNumber,
        managerId: dto.managerId,
        timezone: dto.timezone ?? 'Asia/Kolkata',
        latitude: dto.latitude,
        longitude: dto.longitude,
        geofenceEnabled: dto.geofenceEnabled ?? false,
        geofenceRadius: dto.geofenceRadius ?? 25,
        is_active: dto.is_active ?? true,
      },
    });
  }

  findAll(restaurantId: string) {
    return this.prisma.outlet.findMany({
      where: { restaurantId },
      include: {
        _count: {
          select: {
            inventoryItems: true,
            orders: true,
            tables: true,
            robots: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async findOne(id: string) {
    const outlet = await this.prisma.outlet.findUnique({
      where: { id },
      include: { restaurant: true },
    });
    if (!outlet) throw new NotFoundException('Outlet not found');
    return outlet;
  }

  async update(id: string, data: Partial<CreateOutletDto>) {
    const outlet = await this.prisma.outlet.findUnique({ where: { id } });
    if (!outlet) throw new NotFoundException('Outlet not found');
    const { restaurantId: _ignored, ...safeData } = data;
    return this.prisma.outlet.update({ where: { id }, data: safeData });
  }
}
