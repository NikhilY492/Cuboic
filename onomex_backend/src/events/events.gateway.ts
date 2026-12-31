import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  OnGatewayConnection,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { SocketEvents, SocketRooms, UserRole } from '@onomex/shared';
import { PrismaService } from '../prisma/prisma.service';
import { toGuestOrder } from '../common/guest-order';

@WebSocketGateway({ cors: { origin: '*' } })
export class EventsGateway implements OnGatewayConnection {
  private readonly logger = new Logger(EventsGateway.name);

  @WebSocketServer()
  server: Server;

  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async handleConnection(client: Socket) {
    const rawAuth =
      (client.handshake.auth?.token as string | undefined) ||
      (client.handshake.headers?.authorization as string | undefined);
    const token = rawAuth?.startsWith('Bearer ')
      ? rawAuth.slice(7)
      : rawAuth;
    if (!token) return;

    try {
      const payload = this.jwtService.verify(token, {
        secret: process.env.JWT_SECRET,
      });
      client.data.user = payload;
      if (payload?.restaurantId) {
        client.join(SocketRooms.restaurant(payload.restaurantId));
      }
      if (payload?.outletId) {
        client.join(SocketRooms.outlet(payload.outletId));
      }
    } catch {
      // Unauthenticated / expired tokens are guests and may only follow an order
      return;
    }

    // `client.data.user` is already set, so a `join` sent meanwhile still works
    try {
      const account = await this.prisma.user.findUnique({
        where: { id: client.data.user.sub },
        select: { is_active: true },
      });
      if (!account?.is_active) client.disconnect(true);
    } catch (error) {
      this.logger.error('Could not verify socket user status', error);
    }
  }

  @SubscribeMessage('join')
  async handleJoin(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    payload: { restaurantId?: string; outletId?: string; orderId?: string },
  ) {
    const user = client.data.user;
    if (!user) return this.joinAsGuest(client, payload?.orderId);

    const restaurantId = payload?.restaurantId ?? user.restaurantId;
    const outletId = payload?.outletId ?? user.outletId;

    if (user.role !== UserRole.Admin) {
      if (restaurantId && restaurantId !== user.restaurantId) {
        return { error: 'Forbidden restaurant room' };
      }
      if (outletId && !(await this.canJoinOutlet(user, outletId))) {
        return { error: 'Forbidden outlet room' };
      }
    }

    if (restaurantId) client.join(SocketRooms.restaurant(restaurantId));
    if (outletId) client.join(SocketRooms.outlet(outletId));

    return {
      joined: {
        restaurantId: restaurantId ?? null,
        outletId: outletId ?? null,
      },
    };
  }

  /** Guests follow a single order, identified by its full unguessable id. */
  private joinAsGuest(client: Socket, orderId?: string) {
    if (typeof orderId !== 'string' || !orderId) {
      return { error: 'Authentication required' };
    }
    for (const room of [...client.rooms]) {
      if (room.startsWith(SocketRooms.order(''))) client.leave(room);
    }
    client.join(SocketRooms.order(orderId));
    return { joined: { orderId } };
  }

  private async canJoinOutlet(user: any, outletId: string): Promise<boolean> {
    if (user.outletId) return user.outletId === outletId;
    const outlet = await this.prisma.outlet.findUnique({
      where: { id: outletId },
      select: { restaurantId: true },
    });
    return Boolean(outlet) && outlet!.restaurantId === user.restaurantId;
  }

  emitToRestaurant(
    restaurantId: string,
    event: string,
    data: any,
    outletId?: string | null,
  ) {
    this.server
      .to(SocketRooms.restaurant(restaurantId))
      .emit(`${event}:${restaurantId}`, data);
    if (outletId) {
      this.server
        .to(SocketRooms.outlet(outletId))
        .emit(`${event}:${outletId}`, data);
    }
    if (event === SocketEvents.OrderUpdated && data?.id) {
      this.server
        .to(SocketRooms.order(data.id))
        .emit(`${event}:${restaurantId}`, toGuestOrder(data));
    }
  }
}
