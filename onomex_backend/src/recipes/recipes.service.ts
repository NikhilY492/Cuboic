import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { UpsertRecipeDto } from './dto/upsert-recipe.dto';

@Injectable()
export class RecipesService {
  constructor(private prisma: PrismaService) {}

  async getMenuItemRestaurantId(menuItemId: string): Promise<string> {
    const item = await this.prisma.menuItem.findUnique({
      where: { id: menuItemId },
      select: { restaurantId: true },
    });
    if (!item) throw new NotFoundException('Menu item not found');
    return item.restaurantId;
  }

  async upsert(dto: UpsertRecipeDto) {
    const menuItem = await this.prisma.menuItem.findUnique({
      where: { id: dto.menuItemId },
    });
    if (!menuItem) throw new NotFoundException('Menu item not found');

    return this.prisma.$transaction(async (tx) => {
      const resolvedIngredients: Array<{
        ingredientId: string;
        quantity: number;
      }> = [];

      for (const ing of dto.ingredients) {
        let ingredientId = ing.ingredientId;

        if (!ingredientId && ing.inventoryItemId) {
          const invItem = await tx.inventoryItem.findUnique({
            where: { id: ing.inventoryItemId },
          });
          if (!invItem) {
            throw new NotFoundException(
              `Inventory item ${ing.inventoryItemId} not found`,
            );
          }

          if (invItem.ingredientId) {
            ingredientId = invItem.ingredientId;
          } else {
            const canonical = await tx.ingredient.upsert({
              where: {
                restaurantId_name: {
                  restaurantId: menuItem.restaurantId,
                  name: invItem.name,
                },
              },
              update: {},
              create: {
                restaurantId: menuItem.restaurantId,
                name: invItem.name,
                unit: invItem.unit,
                category: invItem.category,
              },
            });
            await tx.inventoryItem.update({
              where: { id: invItem.id },
              data: { ingredientId: canonical.id },
            });
            ingredientId = canonical.id;
          }
        }

        if (!ingredientId) {
          throw new BadRequestException(
            'Each recipe ingredient must specify ingredientId or inventoryItemId',
          );
        }

        const existing = resolvedIngredients.find(
          (r) => r.ingredientId === ingredientId,
        );
        if (existing) {
          existing.quantity += ing.quantity;
        } else {
          resolvedIngredients.push({ ingredientId, quantity: ing.quantity });
        }
      }

      const existingRecipe = await tx.recipe.findUnique({
        where: { menuItemId: dto.menuItemId },
      });
      if (existingRecipe) {
        await tx.recipeIngredient.deleteMany({
          where: { recipeId: existingRecipe.id },
        });
        await tx.recipe.delete({ where: { id: existingRecipe.id } });
      }

      return tx.recipe.create({
        data: {
          menuItemId: dto.menuItemId,
          instructions: dto.instructions,
          ingredients: {
            create: resolvedIngredients,
          },
        },
        include: {
          ingredients: { include: { ingredient: true } },
        },
      });
    });
  }

  async findByMenuItem(menuItemId: string) {
    const recipe = await this.prisma.recipe.findUnique({
      where: { menuItemId },
      include: {
        menuItem: { select: { id: true, restaurantId: true, name: true } },
        ingredients: { include: { ingredient: true } },
      },
    });
    if (!recipe) {
      throw new NotFoundException('No recipe found for this menu item');
    }
    return recipe;
  }

  findAll(restaurantId?: string) {
    return this.prisma.recipe.findMany({
      where: restaurantId ? { menuItem: { restaurantId } } : undefined,
      include: {
        menuItem: {
          select: { id: true, restaurantId: true, name: true, price: true },
        },
        ingredients: {
          include: {
            ingredient: { select: { id: true, name: true, unit: true } },
          },
        },
      },
    });
  }

  async remove(menuItemId: string) {
    const recipe = await this.prisma.recipe.findUnique({
      where: { menuItemId },
    });
    if (!recipe) throw new NotFoundException('Recipe not found');
    await this.prisma.recipeIngredient.deleteMany({
      where: { recipeId: recipe.id },
    });
    return this.prisma.recipe.delete({ where: { id: recipe.id } });
  }
}
