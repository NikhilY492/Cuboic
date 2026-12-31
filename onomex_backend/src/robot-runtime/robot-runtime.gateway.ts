import { Logger } from '@nestjs/common';
import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  OnGatewayConnection,
} from '@nestjs/websockets';
import { OnEvent } from '@nestjs/event-emitter';
import { JwtService } from '@nestjs/jwt';
import { RobotMode } from '@prisma/client';
import { Server, Socket } from 'socket.io';
import {
  Permission,
  SocketEvents,
  SocketRooms,
  UserRole,
} from '@onomex/shared';
import { RobotRuntimeService } from './robot-runtime.service';
import { RobotsService } from '../robots/robots.service';
import { TelemetryService } from '../telemetry/telemetry.service';
import { DeliveriesService } from '../deliveries/deliveries.service';
import { OrdersService } from '../orders/orders.service';
import { EventsGateway } from '../events/events.gateway';
import { AuthService } from '../auth/auth.service';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from '../users/users.service';

interface OperatorSession {
  sub: string;
  userId: string;
  role: string;
  restaurantId: string | null;
  outletId: string | null;
  permissions: string[];
}

const MODE_MAP: Record<string, RobotMode> = {
  automatic: 'Automatic',
  manual: 'Manual',
  stop: 'Stopped',
  stopped: 'Stopped',
};

function operatorRoom(robotId: string) {
  return `operator_${robotId}`;
}

@WebSocketGateway({
  cors: { origin: '*' },
})
export class RobotRuntimeGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(RobotRuntimeGateway.name);

  @WebSocketServer()
  server: Server;

  constructor(
    private readonly runtimeService: RobotRuntimeService,
    private readonly robotsService: RobotsService,
    private readonly telemetryService: TelemetryService,
    private readonly deliveriesService: DeliveriesService,
    private readonly ordersService: OrdersService,
    private readonly eventsGateway: EventsGateway,
    private readonly authService: AuthService,
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
    private readonly usersService: UsersService,
  ) {}

  handleConnection(client: Socket) {
    this.logger.debug(`Socket connected: ${client.id}`);
  }

  async handleDisconnect(client: Socket) {
    const robot = this.runtimeService.findBySocketId(client.id);
    if (!robot) return;

    this.runtimeService.unregisterRobot(robot.robotId);
    const updated = await this.robotsService.markOffline(robot.robotId);
    this.emitRobotUpdated(updated);
    this.logger.log(`Robot ${robot.robotId} disconnected`);
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private resolveConnectedRobotByIdOrName(
    op: OperatorSession,
    identifier?: string,
  ) {
    const clean = (identifier ?? '').trim();
    if (!clean) return undefined;
    const direct = this.runtimeService.getRobot(clean);
    if (direct) return direct;
    return this.runtimeService.findByName(
      clean,
      op.role === UserRole.Admin ? undefined : op.restaurantId,
      op.role === UserRole.Admin || op.role === UserRole.Owner
        ? undefined
        : op.outletId,
    );
  }

  private async resolveRobotForOperator(
    op: OperatorSession,
    identifier: string,
  ) {
    return this.robotsService.findByIdOrNameForTenant(
      identifier,
      op.restaurantId,
      op.role === UserRole.Owner ? undefined : op.outletId,
      op.role === UserRole.Admin,
    );
  }

  private emitRobotUpdated(robot: any) {
    if (!robot?.restaurantId) return;
    this.eventsGateway.emitToRestaurant(
      robot.restaurantId,
      SocketEvents.RobotUpdated,
      this.robotsService.sanitize(robot),
      robot.outletId,
    );
  }

  private getOperator(client: Socket): OperatorSession | null {
    const session = client.data.operator ?? client.data.user;
    if (!session) return null;
    return {
      sub: session.sub,
      userId: session.userId,
      role: session.role,
      restaurantId: session.restaurantId ?? null,
      outletId: session.outletId ?? null,
      permissions: Array.isArray(session.permissions)
        ? session.permissions
        : [],
    };
  }

  private hasRobotDispatchPermission(op: OperatorSession): boolean {
    if (op.role === UserRole.Admin || op.role === UserRole.Owner) return true;
    return op.permissions.includes(Permission.DispatchRobots);
  }

  private canAccessRobot(
    op: OperatorSession,
    robot: { restaurantId: string; outletId?: string | null },
  ): boolean {
    if (op.role === UserRole.Admin) return true;
    if (!op.restaurantId || op.restaurantId !== robot.restaurantId) {
      return false;
    }
    if (
      op.role !== UserRole.Owner &&
      op.outletId &&
      robot.outletId &&
      op.outletId !== robot.outletId
    ) {
      return false;
    }
    return true;
  }

  private formatBillPayload(order: any) {
    const isTakeaway = order.orderType === 'Takeaway';
    const isReady = order.status === 'Ready';
    let deliverable = true;
    let reason: string | null = null;

    if (isTakeaway) {
      deliverable = false;
      reason = 'Takeaway orders are not delivered to tables';
    } else if (!isReady) {
      deliverable = false;
      reason = `Order must be Ready before delivery (current: ${order.status})`;
    }

    return {
      found: true,
      orderId: order.id,
      billNumber: order.id.slice(-8).toUpperCase(),
      orderStatus: order.status,
      orderType: order.orderType,
      tableId: order.tableId,
      tableNumber: order.table?.table_number ?? null,
      deliverable,
      reason,
      items: (order.items ?? order.orderItems ?? []).map((i: any) => ({
        name: i.name,
        quantity: i.quantity,
      })),
    };
  }

  private async buildRobotDispatchPayload(delivery: any) {
    const rawStops = Array.isArray(delivery.stops) ? delivery.stops : [];
    const tableIds = [
      ...new Set(rawStops.map((s: any) => s.tableId).filter(Boolean)),
    ] as string[];
    const tables =
      tableIds.length > 0
        ? await this.prisma.table.findMany({
            where: { id: { in: tableIds } },
            select: { id: true, table_number: true },
          })
        : [];
    const tableMap = new Map(tables.map((t) => [t.id, t.table_number]));

    return {
      deliveryId: delivery.id,
      robotId: delivery.robotId,
      status: delivery.status,
      stops: rawStops.map((s: any) => ({
        orderId: s.orderId,
        billNumber:
          typeof s.orderId === 'string'
            ? s.orderId.slice(-8).toUpperCase()
            : '',
        tableId: s.tableId,
        tableNumber: tableMap.get(s.tableId) ?? null,
        cabinets: s.cabinets ?? [],
        sequence: s.sequence,
        status: s.status,
      })),
    };
  }

  // ── Internal delivery event relays (POS / API -> Robot) ───────────────────

  @OnEvent('delivery.started')
  async handleDeliveryStartedEvent(delivery: any) {
    const robot = await this.robotsService
      .findOne(delivery.robotId)
      .catch(() => null);
    if (robot) this.emitRobotUpdated(robot);

    const runtimeRobot = this.runtimeService.getRobot(delivery.robotId);
    if (!runtimeRobot || !this.server) return;

    const payload = await this.buildRobotDispatchPayload(delivery);
    this.server.to(runtimeRobot.socketId).emit('robot_dispatch', payload);
  }

  @OnEvent('delivery.cancelled')
  async handleDeliveryCancelledEvent(payload: {
    delivery: any;
    reason?: string;
  }) {
    const { delivery, reason } = payload;
    if (!delivery?.robotId) return;

    const robot = await this.robotsService
      .findOne(delivery.robotId)
      .catch(() => null);
    if (robot) this.emitRobotUpdated(robot);

    const runtimeRobot = this.runtimeService.getRobot(delivery.robotId);
    if (!runtimeRobot || !this.server) return;

    this.server.to(runtimeRobot.socketId).emit('robot_delivery_cancelled', {
      deliveryId: delivery.id,
      robotId: delivery.robotId,
      reason: reason ?? 'CANCELLED',
    });
  }

  // ── Robot authentication & lifecycle ──────────────────────────────────────

  @SubscribeMessage('robot_connect')
  async handleRobotConnect(
    @MessageBody()
    data: { robotId?: string; name?: string; secretKey?: string },
    @ConnectedSocket() client: Socket,
  ) {
    const identifier = (data?.robotId ?? data?.name ?? '').trim();
    const secretKey = data?.secretKey?.trim();

    if (!identifier || !secretKey) {
      client.emit('auth_failed', {
        reason: 'robotId (or name) and secretKey are required',
      });
      return client.disconnect();
    }

    const robot = await this.robotsService.findByIdOrNameWithSecret(
      identifier,
      secretKey,
    );
    if (!robot) {
      client.emit('auth_failed', { reason: 'Invalid robot credentials' });
      return client.disconnect();
    }

    const robotId = robot.id;
    const updated = await this.robotsService.markOnline(robotId);

    this.runtimeService.registerRobot(
      robotId,
      client.id,
      robot.restaurantId,
      robot.outletId ?? null,
      robot.name,
      robot.mode,
    );

    client.join(robotId);
    client.join(SocketRooms.robot(robotId));

    const connectPayload = {
      robotId: updated.id,
      name: updated.name,
      status: updated.status,
      mode: updated.mode,
      speed: updated.speed ?? 0,
      outletId: updated.outletId,
      cabinets: updated.cabinets,
    };

    client.emit('robot_connected', connectPayload);
    this.emitRobotUpdated(updated);
    this.logger.log(
      `Robot ${updated.name} (${robotId}) authenticated & online`,
    );
    return { ok: true, ...connectPayload };
  }

  /**
   * Accepts both Onomex `{ robotId?, telemetry: {...} }` and
   * robot-fleet-server `{ robotId?, data: {...} }` payload shapes.
   */
  @SubscribeMessage('robot_telemetry')
  async handleTelemetry(
    @MessageBody() payload: any,
    @ConnectedSocket() client: Socket,
  ) {
    const runtimeRobot = this.runtimeService.findBySocketId(client.id);
    if (!runtimeRobot) {
      this.logger.warn(`Unauthorized telemetry attempt from ${client.id}`);
      return;
    }

    if (payload?.robotId) {
      const provided = String(payload.robotId).trim();
      const matchesId = provided === runtimeRobot.robotId;
      const matchesName =
        runtimeRobot.name.length > 0 &&
        provided.toLowerCase() === runtimeRobot.name.toLowerCase();
      if (!matchesId && !matchesName) {
        this.logger.warn(
          `Robot ${runtimeRobot.robotId} tried sending telemetry for ${payload.robotId}`,
        );
        return;
      }
    }

    const raw = payload?.telemetry ?? payload?.data;
    if (!raw || typeof raw !== 'object') return;

    const robotId = runtimeRobot.robotId;
    const battery =
      typeof raw.battery === 'number' && Number.isFinite(raw.battery)
        ? raw.battery
        : undefined;
    const location =
      raw.location && typeof raw.location === 'object'
        ? raw.location
        : undefined;
    const speed =
      typeof raw.speed === 'number' && Number.isFinite(raw.speed)
        ? raw.speed
        : undefined;

    await this.telemetryService.recordTelemetry({
      robotId,
      battery: battery ?? 0,
      speed,
      location: location ?? { x: 0, y: 0 },
      status: raw.status,
    });

    const updated = await this.robotsService.updateTelemetry(robotId, {
      battery,
      speed,
      location,
      status: raw.status,
    });

    this.runtimeService.updateHeartbeat(robotId);

    const liveData = {
      name: updated.name,
      battery: updated.battery,
      location: updated.location,
      speed: updated.speed ?? speed ?? 0,
      status: updated.status,
      mode: updated.mode,
      lastSeen: updated.lastSeen,
    };

    const telemetryEvent = {
      robotId,
      data: liveData,
      ...liveData,
    };
    this.server.to(robotId).emit(SocketEvents.TelemetryUpdate, telemetryEvent);
    this.server
      .to(operatorRoom(robotId))
      .emit(SocketEvents.TelemetryUpdate, telemetryEvent);
    this.emitRobotUpdated(updated);
  }

  @SubscribeMessage('robot_heartbeat')
  handleHeartbeat(@ConnectedSocket() client: Socket) {
    const runtimeRobot = this.runtimeService.findBySocketId(client.id);
    if (runtimeRobot) {
      this.runtimeService.updateHeartbeat(runtimeRobot.robotId);
    }
  }

  // ── Bill-number lookup & delivery lifecycle (Robot display) ───────────────

  @SubscribeMessage('robot_lookup_bill')
  async handleLookupBill(
    @MessageBody() data: { billNumber?: string; orderId?: string },
    @ConnectedSocket() client: Socket,
  ) {
    const runtimeRobot = this.runtimeService.findBySocketId(client.id);
    if (!runtimeRobot) {
      const err = { found: false, reason: 'Robot not authenticated' };
      client.emit('robot_bill_response', err);
      return err;
    }

    const billInput = data?.billNumber ?? data?.orderId ?? '';
    const lookup = await this.ordersService.findByBillNumber(
      billInput,
      runtimeRobot.restaurantId,
      runtimeRobot.outletId,
    );

    const response = lookup.found
      ? this.formatBillPayload(lookup.order)
      : {
          found: false,
          ambiguous: Boolean(lookup.ambiguous),
          reason: lookup.reason,
          billNumber: billInput,
        };

    client.emit('robot_bill_response', response);
    return response;
  }

  @SubscribeMessage('robot_start_delivery')
  async handleRobotStartDelivery(
    @MessageBody()
    data: {
      billNumber?: string;
      orderId?: string;
      cabinets?: string[];
      stops?: Array<{
        billNumber?: string;
        orderId?: string;
        cabinets?: string[];
        sequence?: number;
      }>;
    },
    @ConnectedSocket() client: Socket,
  ) {
    const runtimeRobot = this.runtimeService.findBySocketId(client.id);
    if (!runtimeRobot) {
      const err = { ok: false, reason: 'Robot not authenticated' };
      client.emit('robot_delivery_error', err);
      return err;
    }

    const rawStops =
      Array.isArray(data?.stops) && data.stops.length > 0
        ? data.stops
        : [
            {
              billNumber: data?.billNumber,
              orderId: data?.orderId,
              cabinets: data?.cabinets,
              sequence: 1,
            },
          ];

    try {
      const robot = await this.robotsService.findOne(runtimeRobot.robotId);
      const robotCabinets =
        (robot.cabinets as Array<{ id: string; status: string }>) || [];
      const claimed = new Set<string>();
      const resolvedStops: Array<{
        orderId: string;
        tableId: string;
        cabinets: string[];
        sequence: number;
      }> = [];

      for (let i = 0; i < rawStops.length; i++) {
        const stopInput = rawStops[i];
        const billInput = stopInput.billNumber ?? stopInput.orderId ?? '';
        const lookup = await this.ordersService.findByBillNumber(
          billInput,
          runtimeRobot.restaurantId,
          runtimeRobot.outletId,
        );
        if (!lookup.found) {
          throw new Error(lookup.reason);
        }

        const formatted = this.formatBillPayload(lookup.order);
        if (!formatted.deliverable) {
          throw new Error(formatted.reason ?? 'Order is not deliverable');
        }

        let cabinets = Array.isArray(stopInput.cabinets)
          ? stopInput.cabinets.filter(Boolean)
          : [];
        if (cabinets.length === 0) {
          const freeCab = robotCabinets.find(
            (c) => c.status === 'Free' && !claimed.has(c.id),
          );
          if (!freeCab) {
            throw new Error('No free cabinet available on robot');
          }
          cabinets = [freeCab.id];
        }
        cabinets.forEach((c) => claimed.add(c));

        resolvedStops.push({
          orderId: formatted.orderId,
          tableId: formatted.tableId,
          cabinets,
          sequence: stopInput.sequence ?? i + 1,
        });
      }

      const delivery = await this.deliveriesService.create({
        restaurantId: runtimeRobot.restaurantId,
        outletId: runtimeRobot.outletId ?? undefined,
        robotId: runtimeRobot.robotId,
        stops: resolvedStops,
      });

      const response = {
        ok: true,
        ...(await this.buildRobotDispatchPayload(delivery)),
      };
      client.emit('robot_delivery_started', response);
      return response;
    } catch (err: any) {
      const errorPayload = {
        ok: false,
        reason: err?.message ?? 'Failed to start delivery',
      };
      client.emit('robot_delivery_error', errorPayload);
      return errorPayload;
    }
  }

  @SubscribeMessage('robot_stop_delivered')
  async handleRobotStopDelivered(
    @MessageBody()
    data: {
      deliveryId?: string;
      stopIndex?: number;
      orderId?: string;
      billNumber?: string;
    },
    @ConnectedSocket() client: Socket,
  ) {
    const runtimeRobot = this.runtimeService.findBySocketId(client.id);
    if (!runtimeRobot) {
      return { ok: false, reason: 'Robot not authenticated' };
    }

    try {
      const robot = await this.robotsService.findOne(runtimeRobot.robotId);
      const deliveryId = data?.deliveryId ?? robot.currentDeliveryId;
      if (!deliveryId) {
        throw new Error('No active delivery found for this robot');
      }

      const delivery = await this.deliveriesService.findById(deliveryId);
      if (delivery.robotId !== runtimeRobot.robotId) {
        throw new Error('Delivery does not belong to this robot');
      }

      const stops = Array.isArray(delivery.stops)
        ? (delivery.stops as Array<{
            orderId: string;
            status: string;
          }>)
        : [];

      let stopIndex = typeof data?.stopIndex === 'number' ? data.stopIndex : -1;
      if (stopIndex < 0 && data?.orderId) {
        stopIndex = stops.findIndex((s) => s.orderId === data.orderId);
      }
      if (stopIndex < 0 && data?.billNumber) {
        const clean = data.billNumber.trim().replace(/^#+/, '').toUpperCase();
        stopIndex = stops.findIndex((s) =>
          (s.orderId ?? '').toUpperCase().endsWith(clean),
        );
      }
      if (stopIndex < 0) {
        stopIndex = stops.findIndex((s) => s.status === 'Pending');
      }
      if (stopIndex < 0) {
        throw new Error('Matching stop not found in delivery');
      }

      const updated = await this.deliveriesService.confirmStop(
        deliveryId,
        stopIndex,
      );
      const updatedRobot = await this.robotsService.findOne(
        runtimeRobot.robotId,
      );
      this.emitRobotUpdated(updatedRobot);

      const response = {
        ok: true,
        deliveryId: updated.id,
        deliveryStatus: updated.status,
        robotStatus: updatedRobot.status,
        stopIndex,
      };
      client.emit('robot_stop_confirmed', response);
      return response;
    } catch (err: any) {
      const errorPayload = {
        ok: false,
        reason: err?.message ?? 'Failed to confirm stop delivery',
      };
      client.emit('robot_delivery_error', errorPayload);
      return errorPayload;
    }
  }

  @SubscribeMessage('robot_return_complete')
  async handleRobotReturnComplete(@ConnectedSocket() client: Socket) {
    const runtimeRobot = this.runtimeService.findBySocketId(client.id);
    if (!runtimeRobot) {
      return { ok: false, reason: 'Robot not authenticated' };
    }

    const updated = await this.robotsService.completeReturn(
      runtimeRobot.robotId,
    );
    this.emitRobotUpdated(updated);
    const response = {
      ok: true,
      robotId: updated.id,
      status: updated.status,
    };
    client.emit('robot_return_confirmed', response);
    return response;
  }

  // ── External operator remote-control (client.js + Arduino) ────────────────

  @SubscribeMessage('login_request')
  async handleOperatorLogin(
    @MessageBody()
    data: { username?: string; userId?: string; password?: string },
    @ConnectedSocket() client: Socket,
  ) {
    const userId = (data?.userId ?? data?.username ?? '').trim();
    const password = data?.password ?? '';

    if (!userId || !password) {
      const fail = { success: false, reason: 'Username and password required' };
      client.emit('login_response', fail);
      return fail;
    }

    try {
      const user = await this.authService.validateUser(userId, password);
      if (!user) {
        const fail = { success: false, reason: 'Invalid credentials' };
        client.emit('login_response', fail);
        return fail;
      }

      const authResult = this.authService.login(user);
      const session: OperatorSession = {
        sub: authResult.user.id,
        userId: authResult.user.userId,
        role: authResult.user.role,
        restaurantId: authResult.user.restaurantId ?? null,
        outletId: authResult.user.outletId ?? null,
        permissions: authResult.user.permissions ?? [],
      };

      if (!this.hasRobotDispatchPermission(session)) {
        const fail = {
          success: false,
          reason: 'Insufficient permissions for robot control',
        };
        client.emit('login_response', fail);
        return fail;
      }

      client.data.operator = session;
      const ok = {
        success: true,
        token: authResult.access_token,
        user: {
          id: authResult.user.id,
          name: authResult.user.name,
          userId: authResult.user.userId,
          role: authResult.user.role,
          restaurantId: authResult.user.restaurantId,
          outletId: authResult.user.outletId,
        },
      };
      client.emit('login_response', ok);
      this.logger.log(`Operator ${session.userId} authenticated via Socket.IO`);
      return ok;
    } catch (err: any) {
      const fail = {
        success: false,
        reason: err?.message ?? 'Login failed',
      };
      client.emit('login_response', fail);
      return fail;
    }
  }

  @SubscribeMessage('operator_auth')
  async handleOperatorTokenAuth(
    @MessageBody() data: { token?: string },
    @ConnectedSocket() client: Socket,
  ) {
    if (!data?.token) {
      const fail = { success: false, reason: 'Token required' };
      client.emit('login_response', fail);
      return fail;
    }
    try {
      const decoded = this.jwtService.verify(data.token);
      if (!(await this.usersService.isActive(decoded.sub))) {
        const fail = { success: false, reason: 'Account is deactivated' };
        client.emit('login_response', fail);
        return fail;
      }
      const session: OperatorSession = {
        sub: decoded.sub,
        userId: decoded.userId,
        role: decoded.role,
        restaurantId: decoded.restaurantId ?? null,
        outletId: decoded.outletId ?? null,
        permissions: Array.isArray(decoded.permissions)
          ? decoded.permissions
          : [],
      };
      if (!this.hasRobotDispatchPermission(session)) {
        const fail = {
          success: false,
          reason: 'Insufficient permissions for robot control',
        };
        client.emit('login_response', fail);
        return fail;
      }
      client.data.operator = session;
      const ok = { success: true, user: session };
      client.emit('login_response', ok);
      return ok;
    } catch {
      const fail = { success: false, reason: 'Invalid or expired token' };
      client.emit('login_response', fail);
      return fail;
    }
  }

  @SubscribeMessage('check_robot_status')
  async handleCheckRobotStatus(
    @MessageBody() data: { robotId?: string },
    @ConnectedSocket() client: Socket,
  ) {
    const op = this.getOperator(client);
    if (!op) {
      const fail = { exists: false, reason: 'Authentication required' };
      client.emit('robot_status_response', fail);
      return fail;
    }

    const robotId = data?.robotId?.trim();
    if (!robotId) {
      const fail = { exists: false, reason: 'robotId is required' };
      client.emit('robot_status_response', fail);
      return fail;
    }

    const robot = await this.resolveRobotForOperator(op, robotId);
    if (!robot || !this.canAccessRobot(op, robot)) {
      const fail = { exists: false };
      client.emit('robot_status_response', fail);
      return fail;
    }

    const response = {
      exists: true,
      robotId: robot.id,
      name: robot.name,
      // Keep `status: 'online' | 'offline'` compatible with external client.js
      status: robot.isOnline ? 'online' : 'offline',
      robotStatus: robot.status,
      mode: robot.mode,
      isOnline: robot.isOnline,
      lastSeen: robot.lastSeen,
      battery: robot.battery,
      speed: robot.speed ?? 0,
      location: robot.location,
      currentDeliveryId: robot.currentDeliveryId,
    };
    client.emit('robot_status_response', response);
    return response;
  }

  @SubscribeMessage('watch_robot')
  async handleWatchRobot(
    @MessageBody() data: { robotId?: string },
    @ConnectedSocket() client: Socket,
  ) {
    const op = this.getOperator(client);
    if (!op) return { ok: false, reason: 'Authentication required' };

    const robotId = data?.robotId?.trim();
    if (!robotId) return { ok: false, reason: 'robotId is required' };

    const robot = await this.resolveRobotForOperator(op, robotId);
    if (!robot || !this.canAccessRobot(op, robot)) {
      return { ok: false, reason: 'Robot not found or access denied' };
    }

    client.join(operatorRoom(robot.id));
    client.data.watchingRobotId = robot.id;
    return { ok: true, robotId: robot.id, name: robot.name };
  }

  @SubscribeMessage('control_to_robot')
  async handleControlToRobot(
    @MessageBody() data: { robotId?: string; command?: Record<string, any> },
    @ConnectedSocket() client: Socket,
  ) {
    const op = this.getOperator(client);
    if (!op || !this.hasRobotDispatchPermission(op)) {
      return { ok: false, reason: 'Unauthorized' };
    }

    const identifier = data?.robotId?.trim();
    const command = data?.command;
    if (!identifier || !command || typeof command !== 'object') {
      return { ok: false, reason: 'robotId and command are required' };
    }

    const runtimeRobot = this.resolveConnectedRobotByIdOrName(op, identifier);
    if (!runtimeRobot) {
      return { ok: false, reason: 'Robot is offline' };
    }
    const robotId = runtimeRobot.robotId;
    if (!this.canAccessRobot(op, runtimeRobot)) {
      return { ok: false, reason: 'Access denied' };
    }

    // Forward motor command immediately to the authenticated robot socket only
    this.server.to(runtimeRobot.socketId).emit('robot_control', command);

    // Handle mode transition & safety override (only hits DB when mode changes)
    const rawMode =
      typeof command.mode === 'string' ? command.mode.toLowerCase() : '';
    const nextMode = MODE_MAP[rawMode];

    if (nextMode && nextMode !== runtimeRobot.mode) {
      const previousMode = runtimeRobot.mode;
      this.runtimeService.setMode(robotId, nextMode);

      try {
        const updatedRobot = await this.robotsService.updateMode(
          robotId,
          nextMode,
        );

        if (
          (nextMode === 'Manual' || nextMode === 'Stopped') &&
          updatedRobot.currentDeliveryId
        ) {
          const reason =
            nextMode === 'Stopped' ? 'OPERATOR_STOP' : 'MANUAL_OVERRIDE';
          try {
            await this.deliveriesService.cancel(
              updatedRobot.currentDeliveryId,
              reason,
            );
            this.logger.warn(
              `Aborted delivery ${updatedRobot.currentDeliveryId} on ${robotId} due to ${reason}`,
            );
          } catch (cancelErr: any) {
            this.logger.warn(
              `Could not cancel active delivery ${updatedRobot.currentDeliveryId} on ${robotId}: ${cancelErr?.message}`,
            );
          }
        }

        const refreshed = await this.robotsService.findOne(robotId);
        this.emitRobotUpdated(refreshed);
      } catch (err: any) {
        this.runtimeService.setMode(robotId, previousMode);
        this.logger.error(
          `Failed to persist mode change to ${nextMode} for ${robotId}: ${err?.message}`,
        );
      }
    }

    return { ok: true };
  }
}
