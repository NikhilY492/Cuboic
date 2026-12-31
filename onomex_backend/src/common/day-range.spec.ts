import { dayRange } from './day-range';

describe('dayRange', () => {
  it.each([
    [
      'Asia/Kolkata',
      '2026-03-10T20:00:00Z',
      '2026-03-10T18:30:00Z',
      '2026-03-11T18:30:00Z',
    ],
    [
      'Asia/Kolkata',
      '2026-03-10T18:00:00Z',
      '2026-03-09T18:30:00Z',
      '2026-03-10T18:30:00Z',
    ],
    [
      'UTC',
      '2026-03-10T20:00:00Z',
      '2026-03-10T00:00:00Z',
      '2026-03-11T00:00:00Z',
    ],
    // 23-hour day when clocks go forward
    [
      'America/New_York',
      '2026-03-08T12:00:00Z',
      '2026-03-08T05:00:00Z',
      '2026-03-09T04:00:00Z',
    ],
    [
      'not/a-zone',
      '2026-03-10T20:00:00Z',
      '2026-03-10T18:30:00Z',
      '2026-03-11T18:30:00Z',
    ],
  ])('%s at %s', (zone, now, start, end) => {
    const range = dayRange(zone, new Date(now));
    expect([range.start, range.end]).toEqual([new Date(start), new Date(end)]);
  });
});
