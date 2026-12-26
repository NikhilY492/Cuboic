import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class TablesService {
  constructor(private prisma: PrismaService) {}

  create(restaurantId: string, table_number: string, outletId?: string) {
    return this.prisma.table.create({
      data: {
        restaurantId,
        outletId: outletId ?? null,
        table_number,
        is_active: true,
      },
    });
  }

  async findById(id: string) {
    const table = await this.prisma.table.findUnique({ where: { id } });
    if (!table) throw new NotFoundException('Table not found');
    return table;
  }

  updateStatus(id: string, is_active: boolean) {
    return this.prisma.table.update({
      where: { id },
      data: { is_active },
    });
  }
}
