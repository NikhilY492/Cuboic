import { Injectable, NotFoundException } from '@nestjs/common';
import { RobotMode, RobotStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class RobotsService {
  constructor(private prisma: PrismaService) {}

  findAll(restaurantId: string, outletId?: string) {
    return this.prisma.robot.findMany({
      where: {
        restaurantId,
        ...(outletId ? { OR: [{ outletId }, { outletId: null }] } : {}),
      },
    });
  }

  async findOne(id: string) {
    const robot = await this.prisma.robot.findUnique({ where: { id } });
    if (!robot) throw new NotFoundException('Robot not found');
    return robot;
  }

  async findByIdWithSecret(robotId: string) {
    return this.prisma.robot.findUnique({ where: { id: robotId } });
  }

  /**
   * Resolves a robot authenticating via either its database ID or its
   * human-friendly name (case-insensitive) paired with its secretKey.
   */
  async findByIdOrNameWithSecret(identifier: string, secretKey: string) {
    const clean = identifier.trim();
    if (!clean || !secretKey) return null;

    const byId = await this.prisma.robot.findUnique({ where: { id: clean } });
    if (byId) {
      return byId.secretKey === secretKey ? byId : null;
    }

    const byName = await this.prisma.robot.findMany({
      where: { name: { equals: clean, mode: 'insensitive' } },
    });
    return byName.find((r) => r.secretKey === secretKey) ?? null;
  }

  /**
   * Resolves a robot by database ID or human-friendly name inside an
   * operator's tenant scope (case-insensitive).
   */
  async findByIdOrNameForTenant(
    identifier: string,
    restaurantId?: string | null,
    outletId?: string | null,
    isAdmin = false,
  ) {
    const clean = identifier.trim();
    if (!clean) return null;

    const byId = await this.prisma.robot.findUnique({ where: { id: clean } });
    if (byId) return byId;

    return this.prisma.robot.findFirst({
      where: {
        name: { equals: clean, mode: 'insensitive' },
        ...(isAdmin
          ? {}
          : {
              restaurantId: restaurantId ?? undefined,
              ...(outletId ? { OR: [{ outletId }, { outletId: null }] } : {}),
            }),
      },
    });
  }

  sanitize(robot: any) {
    if (!robot) return robot;
    const { secretKey: _secretKey, ...safe } = robot;
    return safe;
  }

  markOnline(robotId: string) {
    return this.prisma.robot.update({
      where: { id: robotId },
      data: { isOnline: true, lastSeen: new Date() },
    });
  }

  markOffline(robotId: string) {
    return this.prisma.robot.update({
      where: { id: robotId },
      data: { isOnline: false },
    });
  }

  updateMode(robotId: string, mode: RobotMode) {
    return this.prisma.robot.update({
      where: { id: robotId },
      data: { mode },
    });
  }

  completeReturn(robotId: string) {
    return this.prisma.robot.update({
      where: { id: robotId },
      data: { status: 'Idle', currentDeliveryId: null },
    });
  }

  async updateTelemetry(robotId: string, telemetry: any) {
    const existing = await this.prisma.robot.findUnique({
      where: { id: robotId },
      select: { status: true },
    });

    const reportedStatus = telemetry?.status as RobotStatus | undefined;
    let nextStatus: RobotStatus | undefined;
    if (
      existing?.status === 'Returning' &&
      reportedStatus === 'Idle'
    ) {
      nextStatus = 'Idle';
    } else if (reportedStatus === 'Error' || reportedStatus === 'Charging') {
      nextStatus = reportedStatus;
    }

    return this.prisma.robot.update({
      where: { id: robotId },
      data: {
        ...(telemetry?.battery !== undefined
          ? { battery: telemetry.battery }
          : {}),
        ...(telemetry?.speed !== undefined ? { speed: telemetry.speed } : {}),
        ...(telemetry?.location !== undefined
          ? { location: telemetry.location }
          : {}),
        ...(nextStatus ? { status: nextStatus } : {}),
        lastSeen: new Date(),
      },
    });
  }
}
