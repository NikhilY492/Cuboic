import { RobotWebRtcGateway } from './robot-webrtc.gateway';

describe('RobotWebRtcGateway', () => {
  const relay = { emit: jest.fn() };
  const socket = (): any => ({
    id: 's1',
    emit: jest.fn(),
    join: jest.fn(),
    disconnect: jest.fn(),
    to: jest.fn(() => relay),
  });
  const make = (active: boolean) =>
    new (RobotWebRtcGateway as any)(
      { findOne: async () => ({ id: 'r1', restaurantId: 'rest-1' }) },
      {},
      { verify: () => ({ sub: 'u1', restaurantId: 'rest-1' }) },
      { isActive: async () => active },
    ) as RobotWebRtcGateway;

  it('refuses a deactivated user', async () => {
    const client = socket();
    await make(false).handleViewerJoin({ robotId: 'r1', token: 't' }, client);
    expect(client.join).not.toHaveBeenCalled();
    expect(client.disconnect).toHaveBeenCalled();
  });

  it("sends a viewer's answer only to the robot they joined", async () => {
    const client = socket();
    const gateway = make(true);
    await gateway.handleViewerJoin({ robotId: 'r1', token: 't' }, client);
    client.to.mockClear();
    gateway.handleAnswer({ robotId: 'r-other', sdp: 'x' }, client);
    expect(client.to.mock.calls).toEqual([['r1']]);
  });
});
