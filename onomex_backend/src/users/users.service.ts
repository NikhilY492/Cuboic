import {
  ForbiddenException,
  Injectable,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  async create(dto: CreateUserDto) {
    dto.userId = dto.userId.trim();
    dto.name = dto.name.trim();

    const existing = await this.prisma.user.findUnique({
      where: { user_id: dto.userId },
    });
    if (existing) throw new ConflictException('User ID already taken');

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const { password_hash: _, ...user } = await this.prisma.user.create({
      data: {
        name: dto.name,
        user_id: dto.userId,
        password_hash: passwordHash,
        role: (dto.role as UserRole) ?? 'Staff',
        customRoleId: dto.customRoleId ?? null,
        restaurantId: dto.restaurantId ?? null,
        outletId: dto.outletId ?? null,
        dashboard_config: dto.dashboard_config ?? [
          'Pending',
          'Preparing',
          'Ready',
          'Robots',
        ],
      },
    });
    return user;
  }

  findAll(restaurantId: string) {
    return this.prisma.user.findMany({
      where: { restaurantId },
      select: {
        id: true,
        name: true,
        user_id: true,
        role: true,
        customRoleId: true,
        customRole: true,
        is_active: true,
        restaurantId: true,
        outletId: true,
        createdAt: true,
        dashboard_config: true,
        email: true,
        phone: true,
        image_url: true,
      },
    });
  }

  async findByUserId(userId: string) {
    return this.prisma.user.findUnique({
      where: { user_id: userId },
      include: {
        outlet: {
          select: {
            id: true,
            restaurantId: true,
          },
        },
        customRole: {
          select: {
            id: true,
            name: true,
            permissions: true,
          },
        },
      },
    });
  }

  async findById(id: string) {
    return this.prisma.user.findUnique({
      where: { id },
      include: {
        outlet: { select: { id: true, restaurantId: true } },
        customRole: { select: { id: true, name: true, permissions: true } },
      },
    });
  }

  async isActive(id: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { is_active: true },
    });
    return user?.is_active === true;
  }

  async assertOutletInRestaurant(
    outletId: string | null | undefined,
    restaurantId: string | null | undefined,
  ) {
    if (!outletId) return;
    const outlet = await this.prisma.outlet.findUnique({
      where: { id: outletId },
      select: { restaurantId: true },
    });
    if (!outlet || outlet.restaurantId !== restaurantId) {
      throw new ForbiddenException('Outlet does not belong to this restaurant');
    }
  }

  async findCustomRoleById(id: string) {
    const role = await this.prisma.customRole.findUnique({ where: { id } });
    if (!role) throw new NotFoundException('Custom role not found');
    return role;
  }

  async updatePassword(id: string, hash: string) {
    return this.prisma.user.update({
      where: { id },
      data: { password_hash: hash },
      select: {
        id: true,
        name: true,
        user_id: true,
        role: true,
        dashboard_config: true,
        email: true,
        phone: true,
        image_url: true,
      },
    });
  }

  async updateProfile(
    id: string,
    dto: { email?: string; phone?: string; image_url?: string },
  ) {
    return this.prisma.user.update({
      where: { id },
      data: { ...dto },
      select: {
        id: true,
        name: true,
        user_id: true,
        role: true,
        restaurantId: true,
        outletId: true,
        email: true,
        phone: true,
        dashboard_config: true,
        image_url: true,
      },
    });
  }

  async update(id: string, dto: UpdateUserDto) {
    const data: any = { ...dto };
    if (dto.password) {
      data.password_hash = await bcrypt.hash(dto.password, 10);
    }
    delete data.password;
    if (dto.userId) {
      data.user_id = dto.userId.trim();
      delete data.userId;
    }

    return this.prisma.user.update({
      where: { id },
      data,
      select: {
        id: true,
        name: true,
        user_id: true,
        role: true,
        restaurantId: true,
        outletId: true,
        customRoleId: true,
        is_active: true,
        dashboard_config: true,
      },
    });
  }

  async remove(id: string) {
    return this.prisma.user.delete({
      where: { id },
      select: { id: true, name: true, user_id: true, role: true },
    });
  }

  async getCustomRoles(restaurantId: string) {
    return this.prisma.customRole.findMany({
      where: { restaurantId },
    });
  }

  async createCustomRole(
    restaurantId: string,
    name: string,
    permissions: string[],
  ) {
    return this.prisma.customRole.create({
      data: {
        restaurantId,
        name,
        permissions,
      },
    });
  }

  async updateCustomRole(id: string, name: string, permissions: string[]) {
    return this.prisma.customRole.update({
      where: { id },
      data: { name, permissions },
    });
  }

  async deleteCustomRole(id: string) {
    return this.prisma.customRole.delete({ where: { id } });
  }
}
