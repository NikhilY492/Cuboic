import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  OnGatewayConnection,
} from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { SocketRooms, UserRole } from '@onomex/shared';

@WebSocketGateway({ cors: { origin: '*' } })
export class EventsGateway implements OnGatewayConnection {
  @WebSocketServer()
  server: Server;

  constructor(private readonly jwtService: JwtService) {}

  handleConnection(client: Socket) {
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
      // Unauthenticated / expired token falls back to scoped guest join
    }
  }

  @SubscribeMessage('join')
  handleJoin(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { restaurantId?: string; outletId?: string },
  ) {
    const user = client.data.user;
    const requestedRestaurantId = payload?.restaurantId;
    const requestedOutletId = payload?.outletId;

    if (user && user.role !== UserRole.Admin) {
      if (
        requestedRestaurantId &&
        user.restaurantId &&
        requestedRestaurantId !== user.restaurantId
      ) {
        return { error: 'Forbidden restaurant room' };
      }
      if (
        requestedOutletId &&
        user.outletId &&
        requestedOutletId !== user.outletId
      ) {
        return { error: 'Forbidden outlet room' };
      }
    }

    // Prevent unauthenticated clients from accumulating multiple tenant rooms
    if (!user) {
      for (const room of client.rooms) {
        if (room.startsWith('restaurant:') || room.startsWith('outlet:')) {
          client.leave(room);
        }
      }
    }

    const targetRestaurantId = requestedRestaurantId ?? user?.restaurantId;
    const targetOutletId = requestedOutletId ?? user?.outletId;

    if (targetRestaurantId) {
      client.join(SocketRooms.restaurant(targetRestaurantId));
    }
    if (targetOutletId) {
      client.join(SocketRooms.outlet(targetOutletId));
    }

    return {
      joined: {
        restaurantId: targetRestaurantId ?? null,
        outletId: targetOutletId ?? null,
      },
    };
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
  }
}
