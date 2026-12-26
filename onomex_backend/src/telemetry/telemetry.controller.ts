import {
  Controller,
  Get,
  Param,
  Query,
  UseGuards,
  Req,
  NotFoundException,
} from '@nestjs/common';
import { TelemetryService } from './telemetry.service';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { assertTenantAccess } from '../common/tenant';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('Staff', 'Owner', 'Admin')
@Controller('telemetry')
export class TelemetryController {
  constructor(
    private readonly telemetryService: TelemetryService,
    private readonly prisma: PrismaService,
  ) {}

  private async assertRobotTenant(req: any, robotId: string) {
    const robot = await this.prisma.robot.findUnique({
      where: { id: robotId },
      select: { restaurantId: true },
    });
    if (!robot) throw new NotFoundException('Robot not found');
    assertTenantAccess(req.user, robot.restaurantId);
  }

  @Get(':robotId/latest')
  async getLatest(@Req() req: any, @Param('robotId') robotId: string) {
    await this.assertRobotTenant(req, robotId);
    return this.telemetryService.getLatest(robotId);
  }

  @Get(':robotId/history')
  async getHistory(
    @Req() req: any,
    @Param('robotId') robotId: string,
    @Query('limit') limit?: string,
  ) {
    await this.assertRobotTenant(req, robotId);
    return this.telemetryService.getHistory(
      robotId,
      limit ? parseInt(limit, 10) : 50,
    );
  }
}
