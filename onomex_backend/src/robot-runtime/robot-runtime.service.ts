import { Injectable } from '@nestjs/common';
import { RobotMode } from '@prisma/client';

export interface ConnectedRobot {
  robotId: string;
  socketId: string;
  restaurantId: string;
  outletId: string | null;
  name: string;
  mode: RobotMode;
  lastHeartbeat: Date;
}

@Injectable()
export class RobotRuntimeService {
  private connectedRobots = new Map<string, ConnectedRobot>();

  registerRobot(
    robotId: string,
    socketId: string,
    restaurantId: string,
    outletId: string | null = null,
    name = '',
    mode: RobotMode = 'Automatic',
  ) {
    this.connectedRobots.set(robotId, {
      robotId,
      socketId,
      restaurantId,
      outletId,
      name,
      mode,
      lastHeartbeat: new Date(),
    });
  }

  unregisterRobot(robotId: string) {
    this.connectedRobots.delete(robotId);
  }

  getRobot(robotId: string) {
    return this.connectedRobots.get(robotId);
  }

  setMode(robotId: string, mode: RobotMode) {
    const robot = this.connectedRobots.get(robotId);
    if (robot) robot.mode = mode;
  }

  updateHeartbeat(robotId: string) {
    const robot = this.connectedRobots.get(robotId);
    if (robot) robot.lastHeartbeat = new Date();
  }

  findBySocketId(socketId: string): ConnectedRobot | undefined {
    for (const robot of this.connectedRobots.values()) {
      if (robot.socketId === socketId) return robot;
    }
    return undefined;
  }

  findByName(
    name: string,
    restaurantId?: string | null,
    outletId?: string | null,
  ): ConnectedRobot | undefined {
    const target = name.trim().toLowerCase();
    if (!target) return undefined;
    for (const robot of this.connectedRobots.values()) {
      if (robot.name.toLowerCase() !== target) continue;
      if (restaurantId && robot.restaurantId !== restaurantId) continue;
      if (outletId && robot.outletId && robot.outletId !== outletId) continue;
      return robot;
    }
    return undefined;
  }
}
