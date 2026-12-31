import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from './events.gateway';

describe('EventsGateway rooms', () => {
  let gateway: EventsGateway;
  let sent: { room: string; event: string; data: any }[];
  let active: boolean;

  beforeEach(async () => {
    sent = [];
    active = true;
    const outlets: any = {
      'out-1': { restaurantId: 'rest-1' },
      'out-2': { restaurantId: 'rest-2' },
    };
    const module = await Test.createTestingModule({
      providers: [
        EventsGateway,
        {
          provide: JwtService,
          useValue: { verify: (token: string) => JSON.parse(token) },
        },
        {
          provide: PrismaService,
          useValue: {
            outlet: {
              findUnique: ({ where }: any) =>
                Promise.resolve(outlets[where.id] ?? null),
            },
            user: { findUnique: () => Promise.resolve({ is_active: active }) },
          },
        },
      ],
    }).compile();
    gateway = module.get(EventsGateway);
    gateway.server = {
      to: (room: string) => ({
        emit: (event: string, data: any) => sent.push({ room, event, data }),
      }),
    } as any;
  });

  async function connect(user?: any) {
    const rooms = new Set<string>(['socket-id']);
    const client: any = {
      data: {},
      rooms,
      handshake: { auth: user ? { token: JSON.stringify(user) } : {}, headers: {} },
      join: (r: string) => rooms.add(r),
      leave: (r: string) => rooms.delete(r),
      disconnect: jest.fn(() => rooms.clear()),
    };
    await gateway.handleConnection(client);
    const join = async (payload: any) => gateway.handleJoin(client, payload);
    return { client, join, rooms: () => [...rooms].filter((r) => r !== 'socket-id') };
  }

  it('guests cannot join restaurant or outlet rooms', async () => {
    const guest = await connect();
    await guest.join({ restaurantId: 'rest-1', outletId: 'out-1' });
    expect(guest.rooms()).toEqual([]);
  });

  it('guests can follow one order at a time', async () => {
    const guest = await connect();
    await guest.join({ orderId: 'o1' });
    await guest.join({ orderId: 'o2' });
    expect(guest.rooms()).toEqual(['order:o2']);
  });

  it('sends order updates to the order room without customer details', () => {
    gateway.emitToRestaurant('rest-1', 'order:updated', {
      id: 'o1',
      status: 'Ready',
      customer: { name: 'Asha' },
    });
    expect(sent).toEqual([
      {
        room: 'restaurant:rest-1',
        event: 'order:updated:rest-1',
        data: { id: 'o1', status: 'Ready', customer: { name: 'Asha' } },
      },
      {
        room: 'order:o1',
        event: 'order:updated:rest-1',
        data: { id: 'o1', status: 'Ready' },
      },
    ]);
  });

  it('does not send print events to the order room', () => {
    gateway.emitToRestaurant('rest-1', 'order:print_kot', { id: 'o1' });
    expect(sent.map((s) => s.room)).toEqual(['restaurant:rest-1']);
  });

  it.each([{ restaurantId: 'rest-2' }, { outletId: 'out-2' }])(
    'staff cannot join another restaurant with %j',
    async (payload) => {
      const staff = await connect({ sub: 'u1', role: 'Owner', restaurantId: 'rest-1' });
      await staff.join(payload);
      expect(staff.rooms()).toEqual(['restaurant:rest-1']);
    },
  );

  it('a user with no restaurant cannot join one', async () => {
    const staff = await connect({ sub: 'u1', role: 'Staff' });
    await staff.join({ restaurantId: 'rest-1' });
    expect(staff.rooms()).toEqual([]);
  });

  it('staff join their own restaurant and outlet', async () => {
    const staff = await connect({ sub: 'u1', role: 'Owner', restaurantId: 'rest-1' });
    await staff.join({ restaurantId: 'rest-1', outletId: 'out-1' });
    expect(staff.rooms()).toEqual(['restaurant:rest-1', 'outlet:out-1']);
  });

  it('disconnects a deactivated user', async () => {
    active = false;
    const staff = await connect({ sub: 'u1', role: 'Owner', restaurantId: 'rest-1' });
    expect(staff.client.disconnect).toHaveBeenCalled();
    expect(staff.rooms()).toEqual([]);
  });
});
