/** Evaluates the subset of Prisma `where` filters used by our services. */
export function matchesWhere(row: any, where: any): boolean {
  return Object.entries(where ?? {}).every(([key, cond]: [string, any]) => {
    if (cond === undefined) return true;
    if (key === 'OR') return cond.some((w: any) => matchesWhere(row, w));
    if (key === 'AND') return [cond].flat().every((w) => matchesWhere(row, w));
    if (key === 'NOT') return ![cond].flat().some((w) => matchesWhere(row, w));
    return matchesValue(row?.[key], cond);
  });
}

function matchesValue(value: any, cond: any): boolean {
  if (cond === null) return value == null;
  if (typeof cond !== 'object' || cond instanceof Date) return value === cond;
  const { mode, ...ops } = cond;
  const text = (s: any) => (mode === 'insensitive' ? s?.toLowerCase() : s);
  return Object.entries(ops).every(([op, arg]: [string, any]) => {
    switch (op) {
      case 'equals':
        return text(value) === text(arg);
      case 'in':
        return arg.includes(value);
      case 'notIn':
        return !arg.includes(value);
      case 'lt':
        return value < arg;
      case 'lte':
        return value <= arg;
      case 'gte':
        return value >= arg;
      case 'not':
        return !matchesValue(value, arg);
      case 'endsWith':
        return Boolean(text(value)?.endsWith(text(arg)));
      case 'is':
        return arg === null ? value == null : matchesWhere(value, arg);
      default:
        // Nested relation filter
        return value != null && matchesWhere(value, { [op]: arg });
    }
  });
}
