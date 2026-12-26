import { Injectable, NotFoundException } from '@nestjs/common';
import { SocketEvents } from '@onomex/shared';
import { PrismaService } from '../prisma/prisma.service';
import { CreateMenuItemDto } from './dto/create-menu-item.dto';
import { UpdateMenuItemDto } from './dto/update-menu-item.dto';
import { EventsGateway } from '../events/events.gateway';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class MenuService {
  constructor(
    private prisma: PrismaService,
    private eventsGateway: EventsGateway,
    private auditService: AuditService,
  ) {}

  async getMenu(
    restaurantId: string,
    tableId?: string,
    categoryId?: string,
    outletId?: string,
  ) {
    let resolvedOutletId = outletId;
    if (tableId) {
      const table = await this.prisma.table.findFirst({
        where: { id: tableId, restaurantId, is_active: true },
      });
      if (!table) throw new NotFoundException('Table not found or inactive');
      resolvedOutletId = resolvedOutletId ?? table.outletId ?? undefined;
    }

    const items = await this.prisma.menuItem.findMany({
      where: {
        restaurantId,
        ...(categoryId ? { categoryId } : {}),
      },
      include: resolvedOutletId
        ? {
            outletOverrides: {
              where: { outletId: resolvedOutletId },
            },
          }
        : undefined,
      orderBy: { display_order: 'asc' },
    });

    return items
      .map((item: any) => {
        const override = item.outletOverrides?.[0];
        const effectiveAvailable =
          override?.isAvailable !== null && override?.isAvailable !== undefined
            ? override.isAvailable
            : item.is_available;
        const effectivePrice =
          override?.price !== null && override?.price !== undefined
            ? override.price
            : item.price;
        const { outletOverrides: _omit, ...rest } = item;
        return {
          ...rest,
          price: effectivePrice,
          is_available: effectiveAvailable,
        };
      })
      .filter((item) => item.is_available);
  }

  getAllForAdmin(restaurantId: string, outletId?: string) {
    return this.prisma.menuItem.findMany({
      where: { restaurantId },
      include: outletId
        ? { outletOverrides: { where: { outletId } } }
        : undefined,
      orderBy: [{ display_order: 'asc' }, { name: 'asc' }],
    });
  }

  async findOne(id: string) {
    const item = await this.prisma.menuItem.findUnique({ where: { id } });
    if (!item) throw new NotFoundException('Menu item not found');
    return item;
  }

  createItem(dto: CreateMenuItemDto) {
    return this.prisma.menuItem.create({
      data: {
        restaurantId: dto.restaurantId,
        categoryId: dto.categoryId,
        name: dto.name,
        description: dto.description,
        price: dto.price,
        image_url: dto.image_url,
        is_available: dto.is_available ?? true,
        display_order: dto.display_order ?? 0,
      },
    });
  }

  async updateItem(id: string, dto: UpdateMenuItemDto) {
    const updated = await this.prisma.menuItem
      .update({
        where: { id },
        data: {
          ...(dto.name !== undefined && { name: dto.name }),
          ...(dto.description !== undefined && {
            description: dto.description,
          }),
          ...(dto.price !== undefined && { price: dto.price }),
          ...(dto.categoryId !== undefined && { categoryId: dto.categoryId }),
          ...(dto.image_url !== undefined && { image_url: dto.image_url }),
          ...(dto.is_available !== undefined && {
            is_available: dto.is_available,
          }),
          ...(dto.display_order !== undefined && {
            display_order: dto.display_order,
          }),
        },
      })
      .catch(() => {
        throw new NotFoundException('Menu item not found');
      });
    return updated;
  }

  async upsertOutletOverride(
    menuItemId: string,
    outletId: string,
    data: { price?: number | null; isAvailable?: boolean | null },
  ) {
    return this.prisma.outletMenuItem.upsert({
      where: { outletId_menuItemId: { outletId, menuItemId } },
      update: {
        ...(data.price !== undefined ? { price: data.price } : {}),
        ...(data.isAvailable !== undefined
          ? { isAvailable: data.isAvailable }
          : {}),
      },
      create: {
        outletId,
        menuItemId,
        price: data.price ?? null,
        isAvailable: data.isAvailable ?? null,
      },
    });
  }

  async bulkUpdate(
    restaurantId: string,
    updates: Array<{ id: string; data: Partial<UpdateMenuItemDto> }>,
  ) {
    return this.prisma.$transaction(
      updates.map((u) =>
        this.prisma.menuItem.update({
          where: { id: u.id, restaurantId },
          data: u.data,
        }),
      ),
    );
  }

  deleteItem(id: string) {
    return this.prisma.menuItem.delete({ where: { id } }).catch(() => {
      throw new NotFoundException('Menu item not found');
    });
  }

  async toggleAvailability(
    id: string,
    is_available: boolean,
    userId: string,
    outletId?: string,
  ) {
    const existing = await this.findOne(id);
    if (outletId) {
      await this.upsertOutletOverride(id, outletId, {
        isAvailable: is_available,
      });
    }

    const item = outletId
      ? { ...existing, is_available }
      : await this.prisma.menuItem.update({
          where: { id },
          data: { is_available },
        });

    await this.auditService.logAction(
      existing.restaurantId,
      userId,
      is_available ? 'Restore Menu Item' : '86 Menu Item',
      {
        itemId: existing.id,
        itemName: existing.name,
        outletId: outletId ?? null,
      },
    );

    this.eventsGateway.emitToRestaurant(
      existing.restaurantId,
      SocketEvents.MenuItem86d,
      {
        itemId: existing.id,
        outletId: outletId ?? null,
        is_available,
      },
      outletId,
    );

    return item;
  }
}
