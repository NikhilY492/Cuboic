import { Prisma } from '@prisma/client';
import { matchesWhere } from './prisma-where';

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

function applyData(row: any, data: any) {
  for (const [key, value] of Object.entries<any>(data)) {
    if (value === undefined) continue;
    if (value && typeof value === 'object' && 'increment' in value) {
      row[key] = (row[key] ?? 0) + value.increment;
    } else if (value && typeof value === 'object' && 'decrement' in value) {
      row[key] = (row[key] ?? 0) - value.decrement;
    } else {
      row[key] = value;
    }
  }
}

/**
 * In-memory Prisma delegate. Every call yields to the event loop first, so
 * concurrent service calls interleave the way they do against Postgres.
 */
export function fakeTable(rows: any[]) {
  const find = (where: any) => rows.filter((r) => matchesWhere(r, where));
  const missing = () =>
    new Prisma.PrismaClientKnownRequestError('Record not found', {
      code: 'P2025',
      clientVersion: 'test',
    });
  const one = async ({ where }: any = {}) => {
    await tick();
    const row = find(where)[0];
    return row ? { ...row } : null;
  };
  return {
    rows,
    findUnique: one,
    findUniqueOrThrow: one,
    findFirst: one,
    findMany: async ({ where }: any = {}) => {
      await tick();
      return find(where).map((r) => ({ ...r }));
    },
    count: async ({ where }: any = {}) => {
      await tick();
      return find(where).length;
    },
    create: async ({ data }: any) => {
      await tick();
      const row = { id: `new-${rows.length + 1}`, ...data };
      rows.push(row);
      return { ...row };
    },
    update: async ({ where, data }: any) => {
      await tick();
      const row = find(where)[0];
      if (!row) throw missing();
      applyData(row, data);
      return { ...row };
    },
    updateMany: async ({ where, data }: any) => {
      await tick();
      const hits = find(where);
      hits.forEach((r) => applyData(r, data));
      return { count: hits.length };
    },
    delete: async ({ where }: any) => {
      await tick();
      const row = find(where)[0];
      if (!row) throw missing();
      rows.splice(rows.indexOf(row), 1);
      return row;
    },
    deleteMany: async ({ where }: any = {}) => {
      await tick();
      const hits = find(where);
      hits.forEach((r) => rows.splice(rows.indexOf(r), 1));
      return { count: hits.length };
    },
  };
}
