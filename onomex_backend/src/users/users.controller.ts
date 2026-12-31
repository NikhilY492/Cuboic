import {
  Controller,
  ForbiddenException,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  UseGuards,
  Req,
  NotFoundException,
} from '@nestjs/common';
import { Permission, UserRole } from '@onomex/shared';
import { UsersService } from './users.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { assertTenantAccess, resolveTenantRestaurantId } from '../common/tenant';

/** Admin accounts are managed by Admins only; Owner accounts by Owners or Admins. */
function assertCanManageRole(actor: any, role?: string | null) {
  if (actor.role === UserRole.Admin) return;
  if (
    role === UserRole.Admin ||
    (role === UserRole.Owner && actor.role !== UserRole.Owner)
  ) {
    throw new ForbiddenException(`You cannot manage ${role} accounts`);
  }
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('Owner', 'Admin', 'Staff')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Post()
  @RequirePermissions(Permission.ManageStaff)
  async create(@Req() req: any, @Body() dto: CreateUserDto) {
    const restaurantId = resolveTenantRestaurantId(req.user, dto.restaurantId);
    assertCanManageRole(req.user, dto.role);
    await this.usersService.assertOutletInRestaurant(
      dto.outletId,
      restaurantId,
    );
    return this.usersService.create({ ...dto, restaurantId });
  }

  @Get()
  findAll(@Req() req: any) {
    const restaurantId = resolveTenantRestaurantId(req.user);
    return this.usersService.findAll(restaurantId);
  }

  @Get('roles')
  getRoles(@Req() req: any) {
    const restaurantId = resolveTenantRestaurantId(req.user);
    return this.usersService.getCustomRoles(restaurantId);
  }

  @Post('roles')
  @RequirePermissions(Permission.ManageStaff)
  createRole(
    @Req() req: any,
    @Body() body: { name: string; permissions: string[] },
  ) {
    const restaurantId = resolveTenantRestaurantId(req.user);
    return this.usersService.createCustomRole(
      restaurantId,
      body.name,
      body.permissions,
    );
  }

  @Patch('roles/:id')
  @RequirePermissions(Permission.ManageStaff)
  async updateRole(
    @Req() req: any,
    @Param('id') id: string,
    @Body() body: { name: string; permissions: string[] },
  ) {
    const existing = await this.usersService.findCustomRoleById(id);
    assertTenantAccess(req.user, existing.restaurantId);
    return this.usersService.updateCustomRole(id, body.name, body.permissions);
  }

  @Delete('roles/:id')
  @RequirePermissions(Permission.ManageStaff)
  async deleteRole(@Req() req: any, @Param('id') id: string) {
    const existing = await this.usersService.findCustomRoleById(id);
    assertTenantAccess(req.user, existing.restaurantId);
    return this.usersService.deleteCustomRole(id);
  }

  @Patch(':id')
  @RequirePermissions(Permission.ManageStaff)
  async update(
    @Req() req: any,
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
  ) {
    const existing = await this.usersService.findById(id);
    if (!existing) throw new NotFoundException('User not found');
    const currentRestaurantId =
      existing.restaurantId ?? existing.outlet?.restaurantId;
    assertTenantAccess(req.user, currentRestaurantId);
    assertCanManageRole(req.user, existing.role);
    assertCanManageRole(req.user, dto.role);
    if (
      dto.restaurantId !== undefined &&
      req.user.role !== UserRole.Admin &&
      dto.restaurantId !== req.user.restaurantId
    ) {
      throw new ForbiddenException('Cannot move staff to another restaurant');
    }
    await this.usersService.assertOutletInRestaurant(
      dto.outletId,
      dto.restaurantId ?? currentRestaurantId,
    );
    return this.usersService.update(id, dto);
  }

  @Delete(':id')
  @RequirePermissions(Permission.ManageStaff)
  async remove(@Req() req: any, @Param('id') id: string) {
    const existing = await this.usersService.findById(id);
    if (!existing) throw new NotFoundException('User not found');
    assertTenantAccess(req.user, existing.restaurantId ?? existing.outlet?.restaurantId);
    assertCanManageRole(req.user, existing.role);
    return this.usersService.remove(id);
  }
}
