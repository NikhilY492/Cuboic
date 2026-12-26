import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  NotFoundException,
  UseGuards,
  Req,
} from '@nestjs/common';
import { Permission, SocketEvents } from '@onomex/shared';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { EventsGateway } from '../events/events.gateway';
import { RestaurantsService } from './restaurants.service';
import { assertTenantAccess } from '../common/tenant';

@Controller('restaurants')
export class RestaurantsController {
  constructor(
    private readonly restaurantsService: RestaurantsService,
    private readonly eventsGateway: EventsGateway,
  ) {}

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Admin')
  @Get()
  async getAll() {
    return this.restaurantsService.findAll();
  }

  @Get(':id/tables')
  async getTables(
    @Param('id') id: string,
    @Query('outletId') outletId?: string,
  ) {
    return this.restaurantsService.findTables(id, outletId);
  }

  @Get(':id')
  async getById(
    @Param('id') id: string,
    @Query('outletId') outletId?: string,
  ) {
    const restaurant = await this.restaurantsService.findById(id, outletId);
    if (!restaurant) {
      throw new NotFoundException('Restaurant not found');
    }
    return restaurant;
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Owner', 'Admin')
  @RequirePermissions(Permission.ManageSettings)
  @Patch(':id')
  async update(
    @Req() req: any,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    assertTenantAccess(req.user, id);
    return this.restaurantsService.update(id, body);
  }

  @Post(':id/call-captain')
  async callCaptain(
    @Param('id') id: string,
    @Body() body: { tableId?: string; tableName?: string; outletId?: string },
  ) {
    const outletId =
      body.outletId ??
      (await this.restaurantsService.resolveTableOutletId(body.tableId));
    this.eventsGateway.emitToRestaurant(
      id,
      SocketEvents.CallCaptain,
      {
        tableId: body.tableId,
        tableName: body.tableName,
        outletId,
        timestamp: new Date().toISOString(),
        message: `Customer at ${body.tableName || 'a table'} needs the Captain!`,
      },
      outletId,
    );
    return { success: true };
  }
}
