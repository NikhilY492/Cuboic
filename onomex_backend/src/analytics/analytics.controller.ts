import {
  Controller,
  Get,
  Param,
  Query,
  UseGuards,
  UseInterceptors,
  Req,
} from '@nestjs/common';
import { CacheInterceptor, CacheTTL } from '@nestjs/cache-manager';
import { Permission } from '@onomex/shared';
import { AnalyticsService } from './analytics.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { UserRole } from '@prisma/client';
import { assertTenantAccess } from '../common/tenant';

@Controller('analytics')
@UseGuards(JwtAuthGuard, RolesGuard)
@UseInterceptors(CacheInterceptor)
@CacheTTL(300000)
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get(':restaurantId/revenue')
  @Roles(UserRole.Owner, UserRole.Admin, UserRole.Manager, UserRole.Captain)
  @RequirePermissions(Permission.ViewAnalytics)
  getRevenueTrends(
    @Req() req: any,
    @Param('restaurantId') restaurantId: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('timeframe') timeframe?: 'daily' | 'weekly' | 'monthly',
  ) {
    assertTenantAccess(req.user, restaurantId);
    return this.analyticsService.getRevenueTrends(
      restaurantId,
      startDate,
      endDate,
      timeframe,
    );
  }

  @Get(':restaurantId/menu')
  @Roles(UserRole.Owner, UserRole.Admin, UserRole.Manager, UserRole.Captain)
  @RequirePermissions(Permission.ViewAnalytics)
  getMenuAnalytics(
    @Req() req: any,
    @Param('restaurantId') restaurantId: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    assertTenantAccess(req.user, restaurantId);
    return this.analyticsService.getMenuAnalytics(
      restaurantId,
      startDate,
      endDate,
    );
  }

  @Get(':restaurantId/customers')
  @Roles(UserRole.Owner, UserRole.Admin, UserRole.Manager, UserRole.Captain)
  @RequirePermissions(Permission.ViewAnalytics)
  getCustomerInsights(
    @Req() req: any,
    @Param('restaurantId') restaurantId: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    assertTenantAccess(req.user, restaurantId);
    return this.analyticsService.getCustomerInsights(
      restaurantId,
      startDate,
      endDate,
    );
  }
}
