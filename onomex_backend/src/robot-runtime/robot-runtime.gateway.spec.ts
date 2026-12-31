import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { RobotRuntimeGateway } from './robot-runtime.gateway';
import { RobotRuntimeService } from './robot-runtime.service';
import { RobotsService } from '../robots/robots.service';
import { TelemetryService } from '../telemetry/telemetry.service';
import { DeliveriesService } from '../deliveries/deliveries.service';
import { OrdersService } from '../orders/orders.service';
import { EventsGateway } from '../events/events.gateway';
import { AuthService } from '../auth/auth.service';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from '../users/users.service';
import { Permission, SocketEvents } from '@onomex/shared';

function makeSocket(id: string, data: Record<string, any> = {}) {
  return {
    id,
    data,
    emit: jest.fn(),
    join: jest.fn(),
    disconnect: jest.fn(),
  } as any;
}

describe('RobotRuntimeGateway', () => {
  let gateway: RobotRuntimeGateway;
  let runtimeService: RobotRuntimeService;
  let robotsService: any;
  let telemetryService: any;
  let deliveriesService: any;
  let ordersService: any;
  let eventsGateway: any;
  let authService: any;
  let prisma: any;
  let jwtService: any;
  let usersService: any;
  let roomEmitter: { emit: jest.Mock };

  beforeEach(async () => {
    roomEmitter = { emit: jest.fn() };
    robotsService = {
      findByIdWithSecret: jest.fn(),
      findByIdOrNameWithSecret: jest.fn(),
      findByIdOrNameForTenant: jest.fn(),
      findOne: jest.fn(),
      markOnline: jest.fn(),
      markOffline: jest.fn(),
      updateMode: jest.fn(),
      updateTelemetry: jest.fn(),
      completeReturn: jest.fn(),
      sanitize: jest.fn((r: any) => {
        if (!r) return r;
        const { secretKey: _secretKey, ...safe } = r;
        return safe;
      }),
    };
    telemetryService = { recordTelemetry: jest.fn() };
    deliveriesService = {
      create: jest.fn(),
      findById: jest.fn(),
      confirmStop: jest.fn(),
      cancel: jest.fn(),
    };
    ordersService = { findByBillNumber: jest.fn() };
    eventsGateway = { emitToRestaurant: jest.fn() };
    authService = { validateUser: jest.fn(), login: jest.fn() };
    jwtService = { verify: jest.fn() };
    usersService = { isActive: jest.fn().mockResolvedValue(true) };
    prisma = { table: { findMany: jest.fn().mockResolvedValue([]) } };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RobotRuntimeGateway,
        RobotRuntimeService,
        { provide: RobotsService, useValue: robotsService },
        { provide: TelemetryService, useValue: telemetryService },
        { provide: DeliveriesService, useValue: deliveriesService },
        { provide: OrdersService, useValue: ordersService },
        { provide: EventsGateway, useValue: eventsGateway },
        { provide: AuthService, useValue: authService },
        { provide: JwtService, useValue: jwtService },
        { provide: UsersService, useValue: usersService },
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    gateway = module.get(RobotRuntimeGateway);
    runtimeService = module.get(RobotRuntimeService);
    gateway.server = { to: jest.fn(() => roomEmitter) } as any;
  });

  const makeRobot = (overrides: any = {}) => ({
    id: 'rob-1',
    restaurantId: 'rest-1',
    outletId: 'outlet-1',
    name: 'CuboBot-1',
    secretKey: 'super-secret',
    status: 'Idle',
    mode: 'Automatic',
    isOnline: true,
    battery: 90,
    speed: 0,
    location: { x: 1, y: 2 },
    currentDeliveryId: null,
    cabinets: [
      { id: 'C1', status: 'Free' },
      { id: 'C2', status: 'Free' },
    ],
    lastSeen: new Date(),
    ...overrides,
  });

  describe('operator_auth', () => {
    it.each([true, false])(
      'active=%s decides whether a valid token is accepted',
      async (active) => {
        jwtService.verify.mockReturnValue({
          sub: 'u1',
          role: 'Owner',
          restaurantId: 'rest-1',
          permissions: Object.values(Permission),
        });
        usersService.isActive.mockResolvedValue(active);
        const sock = makeSocket('s-1');
        const res = await gateway.handleOperatorTokenAuth({ token: 't' }, sock);
        expect(res.success).toBe(active);
        expect(Boolean(sock.data.operator)).toBe(active);
      },
    );
  });

  describe('robot_connect', () => {
    it('rejects connection when secretKey is missing or invalid', async () => {
      const sock = makeSocket('s-1');
      robotsService.findByIdOrNameWithSecret.mockResolvedValue(null);

      await gateway.handleRobotConnect(
        { robotId: 'rob-1', secretKey: 'wrong' },
        sock,
      );

      expect(sock.emit).toHaveBeenCalledWith('auth_failed', {
        reason: 'Invalid robot credentials',
      });
      expect(sock.disconnect).toHaveBeenCalled();
      expect(runtimeService.getRobot('rob-1')).toBeUndefined();
    });

    it('authenticates valid robot by human-friendly name, marks online, and broadcasts sanitized robot:updated', async () => {
      const sock = makeSocket('s-1');
      const robot = makeRobot();
      robotsService.findByIdOrNameWithSecret.mockResolvedValue(robot);
      robotsService.markOnline.mockResolvedValue(robot);

      await gateway.handleRobotConnect(
        { robotId: 'CuboBot-1', secretKey: 'super-secret' },
        sock,
      );

      expect(robotsService.findByIdOrNameWithSecret).toHaveBeenCalledWith(
        'CuboBot-1',
        'super-secret',
      );
      expect(sock.join).toHaveBeenCalledWith('rob-1');
      expect(sock.emit).toHaveBeenCalledWith(
        'robot_connected',
        expect.objectContaining({
          robotId: 'rob-1',
          name: 'CuboBot-1',
          speed: 0,
        }),
      );
      const emitArgs = eventsGateway.emitToRestaurant.mock.calls[0];
      expect(emitArgs[1]).toBe(SocketEvents.RobotUpdated);
      expect(emitArgs[2].secretKey).toBeUndefined();
    });
  });

  describe('robot_telemetry', () => {
    it('accepts fleet-server `data` shape with name, persists speed, and emits robot:updated', async () => {
      runtimeService.registerRobot(
        'rob-1',
        's-1',
        'rest-1',
        'outlet-1',
        'CuboBot-1',
        'Automatic',
      );
      const updated = makeRobot({
        battery: 82,
        speed: 0.7,
        location: { x: 4, y: 5 },
      });
      robotsService.updateTelemetry.mockResolvedValue(updated);

      await gateway.handleTelemetry(
        {
          robotId: 'CuboBot-1',
          data: { battery: 82, location: { x: 4, y: 5 }, speed: 0.7 },
        },
        makeSocket('s-1'),
      );

      expect(telemetryService.recordTelemetry).toHaveBeenCalledWith({
        robotId: 'rob-1',
        battery: 82,
        speed: 0.7,
        location: { x: 4, y: 5 },
        status: undefined,
      });
      expect(robotsService.updateTelemetry).toHaveBeenCalledWith('rob-1', {
        battery: 82,
        speed: 0.7,
        location: { x: 4, y: 5 },
        status: undefined,
      });
      expect(gateway.server.to).toHaveBeenCalledWith('operator_rob-1');
      expect(roomEmitter.emit).toHaveBeenCalledWith(
        SocketEvents.TelemetryUpdate,
        expect.objectContaining({
          robotId: 'rob-1',
          name: 'CuboBot-1',
          speed: 0.7,
          data: expect.objectContaining({
            name: 'CuboBot-1',
            battery: 82,
            speed: 0.7,
          }),
        }),
      );
      expect(eventsGateway.emitToRestaurant).toHaveBeenCalledWith(
        'rest-1',
        SocketEvents.RobotUpdated,
        expect.objectContaining({ name: 'CuboBot-1', speed: 0.7 }),
        'outlet-1',
      );
    });
  });

  describe('bill-number delivery workflow', () => {
    beforeEach(() => {
      runtimeService.registerRobot(
        'rob-1',
        's-1',
        'rest-1',
        'outlet-1',
        'CuboBot-1',
        'Automatic',
      );
    });

    it('looks up a Ready DineIn order by bill number and returns tableNumber', async () => {
      const sock = makeSocket('s-1');
      ordersService.findByBillNumber.mockResolvedValue({
        found: true,
        order: {
          id: 'ord-abcd1234',
          orderType: 'DineIn',
          status: 'Ready',
          tableId: 'tbl-5',
          table: { id: 'tbl-5', table_number: 'T5' },
          items: [{ name: 'Dosa', quantity: 2 }],
        },
      });

      const res = await gateway.handleLookupBill(
        { billNumber: 'ABCD1234' },
        sock,
      );
      expect(res).toMatchObject({
        found: true,
        orderId: 'ord-abcd1234',
        billNumber: 'ABCD1234',
        tableNumber: 'T5',
        deliverable: true,
      });
      expect(sock.emit).toHaveBeenCalledWith('robot_bill_response', res);
    });

    it('starts delivery from bill number, auto-assigning a free cabinet', async () => {
      const sock = makeSocket('s-1');
      robotsService.findOne.mockResolvedValue(makeRobot());
      ordersService.findByBillNumber.mockResolvedValue({
        found: true,
        order: {
          id: 'ord-abcd1234',
          orderType: 'DineIn',
          status: 'Ready',
          tableId: 'tbl-5',
          table: { id: 'tbl-5', table_number: 'T5' },
          items: [],
        },
      });
      prisma.table.findMany.mockResolvedValue([
        { id: 'tbl-5', table_number: 'T5' },
      ]);
      deliveriesService.create.mockResolvedValue({
        id: 'del-1',
        robotId: 'rob-1',
        status: 'InTransit',
        stops: [
          {
            orderId: 'ord-abcd1234',
            tableId: 'tbl-5',
            cabinets: ['C1'],
            sequence: 1,
            status: 'Pending',
          },
        ],
      });

      const res = await gateway.handleRobotStartDelivery(
        { billNumber: 'ABCD1234' },
        sock,
      );
      expect(deliveriesService.create).toHaveBeenCalledWith({
        restaurantId: 'rest-1',
        outletId: 'outlet-1',
        robotId: 'rob-1',
        stops: [
          {
            orderId: 'ord-abcd1234',
            tableId: 'tbl-5',
            cabinets: ['C1'],
            sequence: 1,
          },
        ],
      });
      expect(res).toMatchObject({
        ok: true,
        deliveryId: 'del-1',
        stops: [
          expect.objectContaining({ tableNumber: 'T5', cabinets: ['C1'] }),
        ],
      });
    });
  });

  describe('control_to_robot & manual/stop override', () => {
    beforeEach(() => {
      runtimeService.registerRobot(
        'rob-1',
        's-robot',
        'rest-1',
        'outlet-1',
        'CuboBot-1',
        'Automatic',
      );
    });

    it('rejects unauthenticated control_to_robot commands', async () => {
      const res = await gateway.handleControlToRobot(
        { robotId: 'rob-1', command: { mode: 'stop' } },
        makeSocket('s-anon'),
      );
      expect(res).toEqual({ ok: false, reason: 'Unauthorized' });
      expect(roomEmitter.emit).not.toHaveBeenCalled();
    });

    it('aborts active delivery and switches mode when remote targets robot by human-friendly name', async () => {
      const opSocket = makeSocket('s-op', {
        operator: {
          sub: 'u-1',
          userId: 'staff01',
          role: 'Staff',
          restaurantId: 'rest-1',
          outletId: 'outlet-1',
          permissions: [Permission.DispatchRobots],
        },
      });
      const activeRobot = makeRobot({
        mode: 'Manual',
        currentDeliveryId: 'del-99',
        status: 'Delivering',
      });
      const postCancelRobot = makeRobot({
        mode: 'Manual',
        currentDeliveryId: null,
        status: 'Idle',
      });
      robotsService.updateMode.mockResolvedValue(activeRobot);
      robotsService.findOne.mockResolvedValue(postCancelRobot);
      deliveriesService.cancel.mockResolvedValue({
        id: 'del-99',
        status: 'Cancelled',
      });

      const res = await gateway.handleControlToRobot(
        { robotId: 'CuboBot-1', command: { mode: 'manual', rpm: 100 } },
        opSocket,
      );

      expect(res).toEqual({ ok: true });
      expect(gateway.server.to).toHaveBeenCalledWith('s-robot');
      expect(roomEmitter.emit).toHaveBeenCalledWith('robot_control', {
        mode: 'manual',
        rpm: 100,
      });
      expect(robotsService.updateMode).toHaveBeenCalledWith('rob-1', 'Manual');
      expect(deliveriesService.cancel).toHaveBeenCalledWith(
        'del-99',
        'MANUAL_OVERRIDE',
      );
      expect(runtimeService.getRobot('rob-1')?.mode).toBe('Manual');
      expect(eventsGateway.emitToRestaurant).toHaveBeenCalledWith(
        'rest-1',
        SocketEvents.RobotUpdated,
        expect.objectContaining({ mode: 'Manual' }),
        'outlet-1',
      );
    });

    it('resolves check_robot_status by name inside tenant and includes speed', async () => {
      const opSocket = makeSocket('s-op', {
        operator: {
          sub: 'u-1',
          userId: 'staff01',
          role: 'Staff',
          restaurantId: 'rest-1',
          outletId: 'outlet-1',
          permissions: [Permission.DispatchRobots],
        },
      });
      robotsService.findByIdOrNameForTenant.mockResolvedValue(
        makeRobot({ speed: 0.45 }),
      );

      const res = await gateway.handleCheckRobotStatus(
        { robotId: 'CuboBot-1' },
        opSocket,
      );

      expect(robotsService.findByIdOrNameForTenant).toHaveBeenCalledWith(
        'CuboBot-1',
        'rest-1',
        'outlet-1',
        false,
      );
      expect(res).toMatchObject({
        exists: true,
        robotId: 'rob-1',
        name: 'CuboBot-1',
        status: 'online',
        speed: 0.45,
      });
    });
  });

  describe('handleDisconnect', () => {
    it('marks robot offline and broadcasts robot:updated', async () => {
      runtimeService.registerRobot(
        'rob-1',
        's-1',
        'rest-1',
        'outlet-1',
        'CuboBot-1',
        'Automatic',
      );
      robotsService.markOffline.mockResolvedValue(
        makeRobot({ isOnline: false }),
      );

      await gateway.handleDisconnect(makeSocket('s-1'));

      expect(runtimeService.getRobot('rob-1')).toBeUndefined();
      expect(robotsService.markOffline).toHaveBeenCalledWith('rob-1');
      expect(eventsGateway.emitToRestaurant).toHaveBeenCalledWith(
        'rest-1',
        SocketEvents.RobotUpdated,
        expect.objectContaining({ isOnline: false }),
        'outlet-1',
      );
    });
  });
});
