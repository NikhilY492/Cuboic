import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  UseGuards,
  Req,
} from '@nestjs/common';
import { Permission } from '@onomex/shared';
import { PrintersService } from './printers.service';
import { CreatePrinterDto } from './dto/create-printer.dto';
import { UpdatePrinterDto } from './dto/update-printer.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import {
  assertTenantAccess,
  resolveEffectiveOutletId,
  resolveTenantRestaurantId,
} from '../common/tenant';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('Staff', 'Owner', 'Admin')
@Controller('printers')
export class PrintersController {
  constructor(private readonly printersService: PrintersService) {}

  @Post()
  @RequirePermissions(Permission.ManagePrinters)
  create(@Req() req: any, @Body() createPrinterDto: CreatePrinterDto) {
    const restaurantId = resolveTenantRestaurantId(
      req.user,
      createPrinterDto.restaurantId,
    );
    return this.printersService.create({ ...createPrinterDto, restaurantId });
  }

  @Get()
  findAll(
    @Req() req: any,
    @Query('restaurantId') restaurantId?: string,
    @Query('outletId') outletId?: string,
  ) {
    const resolved = resolveTenantRestaurantId(req.user, restaurantId);
    const resolvedOutlet = resolveEffectiveOutletId(req.user, outletId);
    return this.printersService.findAll(resolved, resolvedOutlet);
  }

  @Get(':id')
  async findOne(@Req() req: any, @Param('id') id: string) {
    const printer = await this.printersService.findOne(id);
    assertTenantAccess(req.user, printer.restaurantId);
    return printer;
  }

  @Patch(':id')
  @RequirePermissions(Permission.ManagePrinters)
  async update(
    @Req() req: any,
    @Param('id') id: string,
    @Body() updatePrinterDto: UpdatePrinterDto,
  ) {
    const printer = await this.printersService.findOne(id);
    assertTenantAccess(req.user, printer.restaurantId);
    return this.printersService.update(id, updatePrinterDto);
  }

  @Delete(':id')
  @RequirePermissions(Permission.ManagePrinters)
  async remove(@Req() req: any, @Param('id') id: string) {
    const printer = await this.printersService.findOne(id);
    assertTenantAccess(req.user, printer.restaurantId);
    return this.printersService.remove(id);
  }

  @Post(':id/test')
  async testPrint(@Req() req: any, @Param('id') id: string) {
    const printer = await this.printersService.findOne(id);
    assertTenantAccess(req.user, printer.restaurantId);
    return this.printersService.testPrint(id);
  }

  @Post('reprint/:orderId')
  async reprintKot(@Req() req: any, @Param('orderId') orderId: string) {
    const order = await this.printersService.findOrder(orderId);
    assertTenantAccess(req.user, order.restaurantId);
    return this.printersService.reprintKot(orderId);
  }

  @Patch('order/:orderId/mark-printed')
  async markOrderPrinted(
    @Req() req: any,
    @Param('orderId') orderId: string,
    @Body('printType') printType: 'KOT' | 'RECEIPT',
  ) {
    const order = await this.printersService.findOrder(orderId);
    assertTenantAccess(req.user, order.restaurantId);
    return this.printersService.markOrderPrinted(orderId, printType);
  }
}
