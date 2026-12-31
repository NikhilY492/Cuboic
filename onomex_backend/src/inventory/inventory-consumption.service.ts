import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

@Injectable()
export class InventoryConsumptionService {
  private readonly logger = new Logger(InventoryConsumptionService.name);

  private readonly ALLOW_NEGATIVE_STOCK =
    process.env.ALLOW_NEGATIVE_STOCK !== 'false';

  private async resolveOrderIngredientNeeds(
    orderId: string,
    tx: Prisma.TransactionClient,
  ) {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: {
        outlet: true,
        orderItems: true,
      },
    });

    if (!order) {
      throw new BadRequestException(`Order ${orderId} not found`);
    }

    if (!order.outletId) {
      this.logger.warn(
        `Order ${orderId} has no outletId. Skipping inventory operation.`,
      );
      return null;
    }

    const items = order.orderItems ?? [];
    if (items.length === 0) return null;

    const recipes = await tx.recipe.findMany({
      where: { menuItemId: { in: items.map((i) => i.menuItemId) } },
      include: { ingredients: { include: { ingredient: true } } },
    });

    const itemIdsWithRecipes = new Set(recipes.map((r) => r.menuItemId));
    for (const item of items) {
      if (!itemIdsWithRecipes.has(item.menuItemId)) {
        this.logger.warn(
          `Menu item ${item.name} (${item.menuItemId}) has no recipe configured.`,
        );
        await tx.auditLog.create({
          data: {
            restaurantId: order.restaurantId,
            outletId: order.outletId,
            userId: order.customerId || 'SYSTEM',
            action: 'INVENTORY_MISSING_RECIPE',
            details: {
              orderId,
              menuItemId: item.menuItemId,
              menuItemName: item.name,
              message: 'Menu item has no recipe configured',
            },
          },
        });
      }
    }

    const needs = new Map<
      string,
      { ingredientId: string; name: string; quantity: number }
    >();

    for (const orderItem of items) {
      const recipe = recipes.find((r) => r.menuItemId === orderItem.menuItemId);
      if (!recipe) continue;

      for (const ing of recipe.ingredients) {
        if (!ing.ingredient) continue;
        const needed = ing.quantity * orderItem.quantity;
        const prev = needs.get(ing.ingredientId);
        needs.set(ing.ingredientId, {
          ingredientId: ing.ingredientId,
          name: ing.ingredient.name,
          quantity: (prev?.quantity ?? 0) + needed,
        });
      }
    }

    if (needs.size === 0) return null;

    const outletInventory = await tx.inventoryItem.findMany({
      where: { outletId: order.outletId },
    });

    const byIngredientId = new Map<string, (typeof outletInventory)[number]>();
    const byName = new Map<string, (typeof outletInventory)[number]>();
    for (const inv of outletInventory) {
      if (inv.ingredientId) byIngredientId.set(inv.ingredientId, inv);
      byName.set(inv.name, inv);
    }

    const resolved: Array<{
      invItem: (typeof outletInventory)[number];
      neededQty: number;
    }> = [];

    for (const need of needs.values()) {
      const invItem =
        byIngredientId.get(need.ingredientId) ?? byName.get(need.name);
      if (!invItem) {
        // An outlet that does not track an ingredient must still be able to sell
        this.logger.warn(
          `Ingredient "${need.name}" is not stocked in outlet ${order.outletId}`,
        );
        await tx.auditLog.create({
          data: {
            restaurantId: order.restaurantId,
            outletId: order.outletId,
            userId: order.customerId || 'SYSTEM',
            action: 'INVENTORY_ITEM_NOT_STOCKED',
            details: {
              orderId,
              ingredientId: need.ingredientId,
              ingredientName: need.name,
              message: 'Recipe ingredient has no stock item in this outlet',
            },
          },
        });
        continue;
      }
      resolved.push({ invItem, neededQty: need.quantity });
    }

    // Always lock rows in the same order so concurrent orders cannot deadlock
    resolved.sort((a, b) => (a.invItem.id < b.invItem.id ? -1 : 1));
    return { order, resolved };
  }

  /** Releases reserved stock (and optionally uses it) relative to the live row. */
  private async takeFromReserved(
    invItemId: string,
    quantity: number,
    tx: Prisma.TransactionClient,
    consume: boolean,
  ) {
    const updated = await tx.inventoryItem.update({
      where: { id: invItemId },
      data: {
        reservedStock: { decrement: quantity },
        ...(consume ? { currentStock: { decrement: quantity } } : {}),
      },
    });
    if (updated.reservedStock >= 0) return updated;
    // The update above holds the row lock, so nothing can change in between
    return tx.inventoryItem.update({
      where: { id: invItemId },
      data: { reservedStock: 0 },
    });
  }

  /**
   * Stage 1 (Pending/Confirmed): reserve stock without deducting currentStock.
   */
  async reserveOrderInventory(
    orderId: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const ctx = await this.resolveOrderIngredientNeeds(orderId, tx);
    if (!ctx) return;

    for (const { invItem, neededQty } of ctx.resolved) {
      const updated = await tx.inventoryItem.update({
        where: { id: invItem.id },
        data: { reservedStock: { increment: neededQty } },
      });
      const left = updated.currentStock - updated.reservedStock;
      if (!this.ALLOW_NEGATIVE_STOCK && left < 0) {
        throw new BadRequestException(
          `Insufficient available stock for ${invItem.name}. Required: ${neededQty}, Available: ${left + neededQty}`,
        );
      }
    }
  }

  /**
   * Stage 2 (Preparing): release reservation and commit StockOut on currentStock.
   */
  async commitOrderInventory(
    orderId: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const ctx = await this.resolveOrderIngredientNeeds(orderId, tx);
    if (!ctx) return;

    const { order, resolved } = ctx;

    for (const { invItem, neededQty } of resolved) {
      const { currentStock: newStock } = await this.takeFromReserved(
        invItem.id,
        neededQty,
        tx,
        true,
      );

      if (!this.ALLOW_NEGATIVE_STOCK && newStock < 0) {
        throw new BadRequestException(
          `Insufficient stock for ${invItem.name}. Required: ${neededQty}, On-hand: ${newStock + neededQty}`,
        );
      }

      await tx.stockTransaction.create({
        data: {
          inventoryItemId: invItem.id,
          outletId: order.outletId!,
          type: 'StockOut',
          quantity: neededQty,
          costPerUnit: invItem.costPerUnit,
          referenceType: 'Order',
          referenceId: orderId,
          notes: `Committed StockOut when order ${orderId} entered Preparing`,
        },
      });

      await tx.auditLog.create({
        data: {
          restaurantId: order.restaurantId,
          outletId: order.outletId,
          userId: order.customerId || 'SYSTEM',
          action: 'INVENTORY_AUTO_DEDUCTION',
          details: {
            orderId,
            inventoryItemId: invItem.id,
            quantityDeducted: neededQty,
            outletId: order.outletId,
          },
        },
      });

      if (newStock <= invItem.reorderLevel) {
        await tx.systemAlert.create({
          data: {
            severity: 'WARNING',
            source: 'InventoryConsumptionService',
            message: `Low stock alert for ${invItem.name}`,
            restaurantId: order.restaurantId,
            details: {
              type: 'LOW_STOCK',
              inventoryItemId: invItem.id,
              inventoryItemName: invItem.name,
              outletId: order.outletId,
              currentStock: newStock,
              reorderLevel: invItem.reorderLevel,
            },
          },
        });
      }
    }
  }

  /**
   * Release reservedStock when a Pending/Confirmed order is cancelled/modified pre-prep.
   */
  async releaseOrderReservation(
    orderId: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const ctx = await this.resolveOrderIngredientNeeds(orderId, tx);
    if (!ctx) return;

    for (const { invItem, neededQty } of ctx.resolved) {
      await this.takeFromReserved(invItem.id, neededQty, tx, false);
    }
  }

  /**
   * Record Wastage when an order is cancelled after entering Preparing (never refunds currentStock).
   */
  async recordPostPrepWastage(
    orderId: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const ctx = await this.resolveOrderIngredientNeeds(orderId, tx);
    if (!ctx) return;

    const { order, resolved } = ctx;
    for (const { invItem, neededQty } of resolved) {
      await tx.stockTransaction.create({
        data: {
          inventoryItemId: invItem.id,
          outletId: order.outletId!,
          type: 'Wastage',
          quantity: neededQty,
          costPerUnit: invItem.costPerUnit,
          referenceType: 'Order',
          referenceId: orderId,
          notes: `Post-prep cancellation wastage for order ${orderId}`,
        },
      });
    }
  }

  /** Backward-compatible alias used by older call sites/tests */
  async consumeOrderInventory(
    orderId: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    return this.commitOrderInventory(orderId, tx);
  }
}
