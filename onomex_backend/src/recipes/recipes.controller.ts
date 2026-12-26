import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
  Req,
} from '@nestjs/common';
import { Permission } from '@onomex/shared';
import { RecipesService } from './recipes.service';
import { UpsertRecipeDto } from './dto/upsert-recipe.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { assertTenantAccess, resolveTenantRestaurantId } from '../common/tenant';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('Staff', 'Owner', 'Admin')
@Controller('recipes')
export class RecipesController {
  constructor(private readonly recipesService: RecipesService) {}

  @Get()
  findAll(@Req() req: any, @Query('restaurantId') restaurantId?: string) {
    const resolved = resolveTenantRestaurantId(req.user, restaurantId);
    return this.recipesService.findAll(resolved);
  }

  @Get('menu-item/:menuItemId')
  async findByMenuItem(
    @Req() req: any,
    @Param('menuItemId') menuItemId: string,
  ) {
    const recipe = await this.recipesService.findByMenuItem(menuItemId);
    assertTenantAccess(req.user, recipe.menuItem.restaurantId);
    return recipe;
  }

  @Post()
  @RequirePermissions(Permission.ManageInventory)
  async upsert(@Req() req: any, @Body() dto: UpsertRecipeDto) {
    const restaurantId = await this.recipesService.getMenuItemRestaurantId(
      dto.menuItemId,
    );
    assertTenantAccess(req.user, restaurantId);
    return this.recipesService.upsert(dto);
  }

  @Put('menu-item/:menuItemId')
  @RequirePermissions(Permission.ManageInventory)
  async update(
    @Req() req: any,
    @Param('menuItemId') menuItemId: string,
    @Body() dto: UpsertRecipeDto,
  ) {
    const restaurantId =
      await this.recipesService.getMenuItemRestaurantId(menuItemId);
    assertTenantAccess(req.user, restaurantId);
    return this.recipesService.upsert({ ...dto, menuItemId });
  }

  @Delete('menu-item/:menuItemId')
  @RequirePermissions(Permission.ManageInventory)
  async remove(@Req() req: any, @Param('menuItemId') menuItemId: string) {
    const restaurantId =
      await this.recipesService.getMenuItemRestaurantId(menuItemId);
    assertTenantAccess(req.user, restaurantId);
    return this.recipesService.remove(menuItemId);
  }
}
