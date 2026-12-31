const DEFAULT_TIME_ZONE = 'Asia/Kolkata';

/** Wall-clock time in `timeZone` minus UTC, in ms, at the given instant. */
function offsetMs(timeZone: string, at: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(at);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)!.value);
  const wall = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return wall - Math.floor(at / 1000) * 1000;
}

export function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || !value) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Calendar day in the outlet's timezone that contains `now`; `end` is exclusive. */
export function dayRange(timeZone?: string | null, now = new Date()) {
  const zone = isTimeZone(timeZone) ? timeZone : DEFAULT_TIME_ZONE;
  const wall = new Date(now.getTime() + offsetMs(zone, now.getTime()));
  const midnight = (dayOffset: number) => {
    const guess = Date.UTC(
      wall.getUTCFullYear(),
      wall.getUTCMonth(),
      wall.getUTCDate() + dayOffset,
    );
    const near = guess - offsetMs(zone, guess);
    return new Date(guess - offsetMs(zone, near));
  };
  return { start: midnight(0), end: midnight(1) };
}

/** Today for one outlet, or for the restaurant's first outlet when none is given. */
export async function businessDayRange(
  prisma: { outlet: { findFirst: (args: any) => Promise<any> } },
  restaurantId: string,
  outletId?: string | null,
) {
  const outlet = await prisma.outlet.findFirst({
    where: { restaurantId, ...(outletId ? { id: outletId } : {}) },
    orderBy: { createdAt: 'asc' },
    select: { timezone: true },
  });
  return dayRange(outlet?.timezone);
}
