import {
  Controller,
  Get,
  Post,
  Body,
  Query,
  UseGuards,
  UseInterceptors,
  Inject,
  Req,
} from '@nestjs/common';
import { CacheInterceptor, CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { Permission } from '@onomex/shared';
import { CategoriesService } from './categories.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { IsString, IsNotEmpty, IsOptional, IsNumber } from 'class-validator';
import { resolveTenantRestaurantId } from '../common/tenant';

class CreateCategoryDto {
  @IsString() @IsOptional() restaurantId?: string;
  @IsString() @IsNotEmpty() name: string;
  @IsOptional() @IsNumber() display_order?: number;
}

@Controller('categories')
export class CategoriesController {
  constructor(
    private readonly categoriesService: CategoriesService,
    @Inject(CACHE_MANAGER) private cacheManager: Cache,
  ) {}

  @UseInterceptors(CacheInterceptor)
  @Get()
  findAll(@Query('restaurantId') restaurantId: string) {
    return this.categoriesService.findAll(restaurantId);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Staff', 'Owner', 'Admin')
  @RequirePermissions(Permission.ManageMenu)
  async create(@Req() req: any, @Body() dto: CreateCategoryDto) {
    const restaurantId = resolveTenantRestaurantId(req.user, dto.restaurantId);
    const cat = await this.categoriesService.create({
      ...dto,
      restaurantId,
    });
    if ((this.cacheManager as any).clear) {
      await (this.cacheManager as any).clear();
    } else if ((this.cacheManager as any).reset) {
      await (this.cacheManager as any).reset();
    }
    return cat;
  }
}
