import { fakeTable } from '../../test/support/fake-table';
import { RobotsService } from './robots.service';

describe('RobotsService', () => {
  const make = (robot: any) => {
    const table = fakeTable([
      {
        id: 'r1',
        restaurantId: 'rest-1',
        outletId: 'out-1',
        name: 'Bot',
        currentDeliveryId: null,
        ...robot,
      },
    ]);
    return { table, service: new RobotsService({ robot: table } as any) };
  };

  it.each([
    ['Charging', null, 'Idle'],
    ['Error', null, 'Idle'],
    ['Returning', null, 'Idle'],
    ['Error', 'd1', 'Delivering'],
    ['Delivering', 'd1', 'Delivering'],
    ['Assigned', null, 'Assigned'],
  ])(
    '%s robot (delivery %s) reporting Idle becomes %s',
    async (status, currentDeliveryId, expected) => {
      const { table, service } = make({ status, currentDeliveryId });
      await service.updateTelemetry('r1', { status: 'Idle' });
      expect(table.rows[0].status).toBe(expected);
    },
  );

  it("does not resolve another restaurant's robot by id", async () => {
    const { service } = make({});
    expect(await service.findByIdOrNameForTenant('r1', 'rest-2')).toBeNull();
    expect(
      await service.findByIdOrNameForTenant('r1', 'rest-1', 'out-2'),
    ).toBeNull();
    expect(await service.findByIdOrNameForTenant('r1', undefined)).toBeNull();
    expect(
      await service.findByIdOrNameForTenant('r1', 'rest-1', 'out-1'),
    ).toMatchObject({ id: 'r1' });
    expect(
      await service.findByIdOrNameForTenant('r1', null, null, true),
    ).toMatchObject({ id: 'r1' });
  });
});
