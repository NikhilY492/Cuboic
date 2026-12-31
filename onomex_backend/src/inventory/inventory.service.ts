import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { SocketEvents } from '@onomex/shared';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../events/events.gateway';
import { CreateInventoryItemDto } from './dto/create-inventory-item.dto';
import {
  BulkInventoryUpdateDto,
  UpdateInventoryItemDto,
} from './dto/update-inventory-item.dto';
import { StockInDto, StockAdjustDto } from './dto/stock-operations.dto';

@Injectable()
export class InventoryService {
  constructor(
    private prisma: PrismaService,
    private eventsGateway: EventsGateway,
  ) {}

  async getOutletContext(outletId: string) {
    const outlet = await this.prisma.outlet.findUnique({
      where: { id: outletId },
      select: { id: true, restaurantId: true },
    });
    if (!outlet) throw new NotFoundException('Outlet not found');
    return outlet;
  }

  // ── Canonical Restaurant Ingredients ─────────────────────────────────────

  findIngredients(restaurantId: string) {
    return this.prisma.ingredient.findMany({
      where: { restaurantId },
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
    });
  }

  createIngredient(
    restaurantId: string,
    data: { name: string; unit: string; category?: string },
  ) {
    return this.prisma.ingredient.upsert({
      where: { restaurantId_name: { restaurantId, name: data.name } },
      update: {
        unit: data.unit,
        ...(data.category ? { category: data.category } : {}),
      },
      create: {
        restaurantId,
        name: data.name,
        unit: data.unit,
        category: data.category ?? 'General',
      },
    });
  }

  // ── Outlet Inventory Item CRUD ───────────────────────────────────────────

  async create(dto: CreateInventoryItemDto) {
    const outlet = await this.getOutletContext(dto.outletId);
    let ingredientId = dto.ingredientId;
    if (!ingredientId) {
      const ingredient = await this.createIngredient(outlet.restaurantId, {
        name: dto.name,
        unit: dto.unit,
        category: dto.category,
      });
      ingredientId = ingredient.id;
    }

    return this.prisma.inventoryItem.create({
      data: {
        ...dto,
        ingredientId,
      },
    });
  }

  findAll(outletId: string) {
    return this.prisma.inventoryItem.findMany({
      where: { outletId },
      include: { ingredient: true },
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
    });
  }

  async findLowStock(outletId: string) {
    const items = await this.prisma.inventoryItem.findMany({
      where: { outletId },
    });
    return items.filter(
      (i) => i.currentStock - i.reservedStock <= i.reorderLevel,
    );
  }

  async findOne(id: string) {
    const item = await this.prisma.inventoryItem.findUnique({
      where: { id },
      include: {
        outlet: { select: { id: true, restaurantId: true } },
        ingredient: true,
        transactions: { orderBy: { createdAt: 'desc' }, take: 20 },
      },
    });
    if (!item) throw new NotFoundException('Inventory item not found');
    return item;
  }

  async update(id: string, data: UpdateInventoryItemDto) {
    const item = await this.prisma.inventoryItem.findUnique({ where: { id } });
    if (!item) throw new NotFoundException('Inventory item not found');
    return this.prisma.inventoryItem.update({ where: { id }, data });
  }

  async remove(id: string) {
    const item = await this.prisma.inventoryItem.findUnique({ where: { id } });
    if (!item) throw new NotFoundException('Inventory item not found');
    const history = await this.prisma.stockTransaction.count({
      where: { inventoryItemId: id },
    });
    if (history > 0) {
      throw new ConflictException(
        `"${item.name}" has stock history and cannot be deleted. Set its stock to 0 instead.`,
      );
    }
    return this.prisma.inventoryItem.delete({ where: { id } });
  }

  async bulkUpdate(outletId: string, updates: BulkInventoryUpdateDto[]) {
    const outlet = await this.getOutletContext(outletId);
    const results = await this.prisma.$transaction(
      updates.map((u) =>
        this.prisma.inventoryItem.update({
          where: { id: u.id, outletId },
          data: u.data,
        }),
      ),
    );
    this.eventsGateway.emitToRestaurant(
      outlet.restaurantId,
      'inventory:bulk-updated',
      { count: results.length, outletId },
      outlet.id,
    );
    return results;
  }

  // ── Stock In / Adjust ────────────────────────────────────────────────────

  async stockIn(id: string, dto: StockInDto) {
    const item = await this.prisma.inventoryItem.findUnique({
      where: { id },
      include: { outlet: { select: { id: true, restaurantId: true } } },
    });
    if (!item) throw new NotFoundException('Inventory item not found');

    const updated = await this.prisma.$transaction(async (tx) => {
      const stocked = await tx.inventoryItem.update({
        where: { id },
        data: { currentStock: { increment: dto.quantity } },
      });
      await tx.stockTransaction.create({
        data: {
          inventoryItemId: id,
          outletId: item.outletId,
          type: 'StockIn',
          quantity: dto.quantity,
          costPerUnit: dto.costPerUnit ?? item.costPerUnit,
          referenceId: dto.referenceId,
          notes: dto.notes,
        },
      });
      if (!dto.costPerUnit) return stocked;

      const before = Math.max(0, stocked.currentStock - dto.quantity);
      const costPerUnit =
        (before * stocked.costPerUnit + dto.quantity * dto.costPerUnit) /
        (before + dto.quantity);
      return tx.inventoryItem.update({ where: { id }, data: { costPerUnit } });
    });

    this.eventsGateway.emitToRestaurant(
      item.outlet.restaurantId,
      SocketEvents.InventoryUpdated,
      updated,
      item.outletId,
    );
    return updated;
  }

  async adjust(id: string, dto: StockAdjustDto) {
    if (dto.countedStock !== undefined && dto.type !== 'Correction') {
      throw new BadRequestException(
        'countedStock can only be used with a Correction',
      );
    }
    const item = await this.prisma.inventoryItem.findUnique({
      where: { id },
      include: { outlet: { select: { id: true, restaurantId: true } } },
    });
    if (!item) throw new NotFoundException('Inventory item not found');

    const updated = await this.prisma.$transaction(async (tx) => {
      let change = -(dto.quantity ?? 0);
      let notes = dto.notes;
      if (dto.countedStock !== undefined) {
        const live = await tx.inventoryItem.findUniqueOrThrow({
          where: { id },
        });
        change = dto.countedStock - live.currentStock;
        notes = [
          `Stock count: ${live.currentStock} → ${dto.countedStock}`,
          notes,
        ]
          .filter(Boolean)
          .join('. ');
      }
      let adjusted = await tx.inventoryItem.update({
        where: { id },
        data: { currentStock: { increment: change } },
      });
      if (adjusted.currentStock < 0) {
        adjusted = await tx.inventoryItem.update({
          where: { id },
          data: { currentStock: 0 },
        });
      }
      await tx.stockTransaction.create({
        data: {
          inventoryItemId: id,
          outletId: item.outletId,
          type: dto.type,
          quantity: Math.abs(change),
          notes,
        },
      });
      return adjusted;
    });

    this.eventsGateway.emitToRestaurant(
      item.outlet.restaurantId,
      SocketEvents.InventoryUpdated,
      updated,
      item.outletId,
    );
    return updated;
  }

  // ── Shared Canonical Ingredient Resolution ───────────────────────────────

  private async resolveNeeds(
    outletId: string,
    items: Array<{ itemId: string; quantity: number }>,
  ) {
    const recipes = await this.prisma.recipe.findMany({
      where: { menuItemId: { in: items.map((i) => i.itemId) } },
      include: { ingredients: { include: { ingredient: true } } },
    });

    const needByIngredientId = new Map<
      string,
      { ingredientId: string; name: string; needed: number }
    >();

    for (const orderItem of items) {
      const recipe = recipes.find((r) => r.menuItemId === orderItem.itemId);
      if (!recipe) continue;
      for (const ing of recipe.ingredients) {
        if (!ing.ingredient) continue;
        const needed = ing.quantity * orderItem.quantity;
        const prev = needByIngredientId.get(ing.ingredientId);
        needByIngredientId.set(ing.ingredientId, {
          ingredientId: ing.ingredientId,
          name: ing.ingredient.name,
          needed: (prev?.needed ?? 0) + needed,
        });
      }
    }

    const outletItems = await this.prisma.inventoryItem.findMany({
      where: { outletId },
    });

    const byIngredientId = new Map<string, (typeof outletItems)[number]>();
    const byName = new Map<string, (typeof outletItems)[number]>();
    for (const inv of outletItems) {
      if (inv.ingredientId) byIngredientId.set(inv.ingredientId, inv);
      byName.set(inv.name, inv);
    }

    return { needByIngredientId, byIngredientId, byName };
  }

  async deductForOrder(
    outletId: string,
    orderId: string,
    items: Array<{ itemId: string; quantity: number }>,
  ): Promise<void> {
    const outlet = await this.getOutletContext(outletId);
    const { needByIngredientId, byIngredientId, byName } =
      await this.resolveNeeds(outletId, items);

    if (needByIngredientId.size === 0) return;

    const ops: Array<{ inv: any; needed: number }> = [];
    for (const need of needByIngredientId.values()) {
      const inv =
        byIngredientId.get(need.ingredientId) ?? byName.get(need.name);
      if (!inv) {
        throw new BadRequestException(
          `Inventory item "${need.name}" not found in outlet ${outletId}`,
        );
      }
      const available = inv.currentStock - inv.reservedStock;
      if (available < need.needed) {
        throw new BadRequestException(
          `Insufficient stock for "${inv.name}": need ${need.needed}${inv.unit}, available ${available}${inv.unit}`,
        );
      }
      ops.push({ inv, needed: need.needed });
    }

    await this.prisma.$transaction(
      ops.flatMap(({ inv, needed }) => [
        this.prisma.inventoryItem.update({
          where: { id: inv.id },
          data: { currentStock: { decrement: needed } },
        }),
        this.prisma.stockTransaction.create({
          data: {
            inventoryItemId: inv.id,
            outletId,
            type: 'StockOut',
            quantity: needed,
            referenceType: 'Order',
            referenceId: orderId,
            notes: `Auto-deducted for order ${orderId}`,
          },
        }),
      ]),
    );

    this.eventsGateway.emitToRestaurant(
      outlet.restaurantId,
      'inventory:deducted',
      { orderId, outletId },
      outlet.id,
    );
  }

  async refundForOrder(
    outletId: string,
    orderId: string,
    items: Array<{ itemId: string; quantity: number }>,
  ): Promise<void> {
    const outlet = await this.getOutletContext(outletId);
    const { needByIngredientId, byIngredientId, byName } =
      await this.resolveNeeds(outletId, items);

    if (needByIngredientId.size === 0) return;

    const ops = Array.from(needByIngredientId.values())
      .map((need) => ({
        inv: byIngredientId.get(need.ingredientId) ?? byName.get(need.name),
        needed: need.needed,
      }))
      .filter((x): x is { inv: NonNullable<typeof x.inv>; needed: number } =>
        Boolean(x.inv),
      );

    await this.prisma.$transaction(
      ops.flatMap(({ inv, needed }) => [
        this.prisma.inventoryItem.update({
          where: { id: inv.id },
          data: { currentStock: { increment: needed } },
        }),
        this.prisma.stockTransaction.create({
          data: {
            inventoryItemId: inv.id,
            outletId,
            type: 'StockIn',
            quantity: needed,
            referenceType: 'Order',
            referenceId: orderId,
            notes: `Auto-refunded due to pre-prep order modification ${orderId}`,
          },
        }),
      ]),
    );

    this.eventsGateway.emitToRestaurant(
      outlet.restaurantId,
      'inventory:refunded',
      { orderId, outletId },
      outlet.id,
    );
  }

  async checkAvailability(
    outletId: string,
    items: Array<{ itemId: string; quantity: number }>,
  ): Promise<{ available: boolean; unavailable: string[] }> {
    const { needByIngredientId, byIngredientId, byName } =
      await this.resolveNeeds(outletId, items);

    const unavailable: string[] = [];
    for (const need of needByIngredientId.values()) {
      const inv =
        byIngredientId.get(need.ingredientId) ?? byName.get(need.name);
      if (!inv) {
        unavailable.push(need.name);
        continue;
      }
      const avail = inv.currentStock - inv.reservedStock;
      if (avail < need.needed) {
        unavailable.push(inv.name);
      }
    }

    return { available: unavailable.length === 0, unavailable };
  }
}
