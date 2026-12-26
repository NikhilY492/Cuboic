import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class RestaurantsService {
  constructor(private prisma: PrismaService) {}

  async findById(id: string, outletId?: string) {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id },
      include: {
        outlets: { orderBy: { createdAt: 'asc' } },
        tables: outletId
          ? {
              where: {
                OR: [{ outletId }, { outletId: null }],
              },
            }
          : true,
      },
    });
    if (!restaurant) return null;

    const activeOrders = await this.prisma.order.findMany({
      where: {
        restaurantId: id,
        ...(outletId ? { outletId } : {}),
        status: {
          in: ['Pending', 'Confirmed', 'Preparing', 'Ready', 'Assigned'],
        },
        orderType: 'DineIn',
      },
      select: { tableId: true },
    });

    const occupiedTableIds = new Set(activeOrders.map((o) => o.tableId));

    const targetOutlet =
      (outletId
        ? restaurant.outlets.find((o) => o.id === outletId)
        : undefined) ?? restaurant.outlets[0];

    return {
      ...restaurant,
      // Expose active outlet geofence & timezone for QR clients while owning them on Outlet
      latitude: targetOutlet?.latitude ?? null,
      longitude: targetOutlet?.longitude ?? null,
      geofenceEnabled: targetOutlet?.geofenceEnabled ?? false,
      geofenceRadius: targetOutlet?.geofenceRadius ?? 25,
      timezone: targetOutlet?.timezone ?? 'Asia/Kolkata',
      activeOutletId: targetOutlet?.id ?? null,
      tables: restaurant.tables.map((t) => ({
        ...t,
        is_occupied:
          t.table_number.toLowerCase() === 'takeaway'
            ? false
            : occupiedTableIds.has(t.id),
      })),
    };
  }

  async findTables(restaurantId: string, outletId?: string) {
    const tables = await this.prisma.table.findMany({
      where: {
        restaurantId,
        ...(outletId ? { OR: [{ outletId }, { outletId: null }] } : {}),
      },
    });

    const hasTakeaway = tables.some(
      (t) => t.table_number.toLowerCase() === 'takeaway',
    );
    if (!hasTakeaway) {
      const takeawayTable = await this.prisma.table.create({
        data: {
          restaurantId,
          outletId: outletId ?? null,
          table_number: 'Takeaway',
          is_active: true,
        },
      });
      tables.push(takeawayTable);
    }

    return tables;
  }

  async resolveTableOutletId(tableId?: string): Promise<string | null> {
    if (!tableId) return null;
    const table = await this.prisma.table.findUnique({
      where: { id: tableId },
      select: { outletId: true },
    });
    return table?.outletId ?? null;
  }

  findAll() {
    return this.prisma.restaurant.findMany();
  }

  create(data: { name: string; description?: string; logoUrl?: string }) {
    return this.prisma.restaurant.create({ data });
  }

  async update(id: string, data: any) {
    const {
      latitude,
      longitude,
      geofenceEnabled,
      geofenceRadius,
      timezone,
      outletId,
      ...restaurantData
    } = data ?? {};

    const updated = await this.prisma.restaurant.update({
      where: { id },
      data: restaurantData,
    });

    const hasOutletPhysicalFields =
      latitude !== undefined ||
      longitude !== undefined ||
      geofenceEnabled !== undefined ||
      geofenceRadius !== undefined ||
      timezone !== undefined;

    if (hasOutletPhysicalFields) {
      const targetOutlet = outletId
        ? await this.prisma.outlet.findFirst({
            where: { id: outletId, restaurantId: id },
          })
        : await this.prisma.outlet.findFirst({
            where: { restaurantId: id },
            orderBy: { createdAt: 'asc' },
          });

      if (targetOutlet) {
        await this.prisma.outlet.update({
          where: { id: targetOutlet.id },
          data: {
            ...(latitude !== undefined ? { latitude } : {}),
            ...(longitude !== undefined ? { longitude } : {}),
            ...(geofenceEnabled !== undefined ? { geofenceEnabled } : {}),
            ...(geofenceRadius !== undefined ? { geofenceRadius } : {}),
            ...(timezone !== undefined ? { timezone } : {}),
          },
        });
      }
    }

    return updated;
  }
}
