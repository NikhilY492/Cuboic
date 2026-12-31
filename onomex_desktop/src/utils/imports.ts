type Row = Record<string, any>

const nameKey = (name: string) => name.trim().toLowerCase()

/** Rows as users see them: the header is row 1. Throws before anything is sent. */
function readRows(rows: Row[], nameColumns: string[]) {
  const seen = new Set<string>()
  return rows.map((row, i) => {
    const at = `Row ${i + 2}`
    const text = (...columns: string[]) => {
      const value = columns.map((c) => row[c]).find((v) => v !== undefined && v !== '')
      return value === undefined ? undefined : String(value).trim()
    }
    const number = (...columns: string[]) => {
      const value = text(...columns)
      if (value === undefined) return undefined
      const n = Number(value)
      if (!Number.isFinite(n) || n < 0) throw new Error(`${at}: ${columns[0]} must be 0 or more`)
      return n
    }
    const name = text(...nameColumns)
    if (!name) throw new Error(`${at}: ${nameColumns[0]} is missing`)
    if (seen.has(nameKey(name))) throw new Error(`${at}: "${name}" is listed twice`)
    seen.add(nameKey(name))
    return { at, name, text, number }
  })
}

const defined = <T extends Row>(obj: T) =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>

export function planInventoryImport(
  rows: Row[],
  existing: Array<{ id: string; name: string; currentStock: number }>,
  outletId: string
) {
  const byName = new Map(existing.map((i) => [nameKey(i.name), i]))
  const updates: Array<{ id: string; data: Row }> = []
  const counts: Array<{ id: string; countedStock: number }> = []
  const creates: Row[] = []

  for (const { name, text, number } of readRows(rows, ['Name', 'name'])) {
    const details = defined({
      unit: text('Unit', 'unit'),
      category: text('Category', 'category'),
      reorderLevel: number('ReorderPoint', 'ReorderLevel', 'reorderPoint', 'reorderLevel'),
      costPerUnit: number('CostPerUnit', 'costPerUnit'),
    })
    const stock = number('CurrentStock', 'currentStock')
    const item = byName.get(nameKey(name))
    if (!item) {
      creates.push({
        outletId,
        name,
        unit: 'kg',
        category: 'General',
        ...details,
        currentStock: stock ?? 0,
      })
      continue
    }
    if (Object.keys(details).length > 0) updates.push({ id: item.id, data: details })
    if (stock !== undefined && stock !== item.currentStock) {
      counts.push({ id: item.id, countedStock: stock })
    }
  }
  return { updates, counts, creates }
}

export function planMenuImport(
  rows: Row[],
  dishes: Array<{ id: string; name: string }>,
  categories: Array<{ id: string; name: string }>
) {
  const byName = new Map(dishes.map((d) => [nameKey(d.name), d]))
  const known = new Set(categories.map((c) => nameKey(c.name)))
  const newCategories: string[] = []
  const updates: Array<{ id: string; price?: number; category?: string }> = []
  const creates: Array<{ name: string; price: number; category: string }> = []

  for (const { at, name, text, number } of readRows(rows, ['Dish', 'Name', 'name'])) {
    const price = number('Price', 'price')
    let category = text('Category', 'category')
    const dish = byName.get(nameKey(name))
    if (dish) {
      updates.push({ id: dish.id, ...defined({ price, category }) })
    } else {
      if (price === undefined) throw new Error(`${at}: Price is missing for "${name}"`)
      category ??= 'General'
      creates.push({ name, price, category })
    }
    if (category && !known.has(nameKey(category))) {
      known.add(nameKey(category))
      newCategories.push(category)
    }
  }
  return { newCategories, updates, creates }
}

export const findByName = <T extends { name: string }>(list: T[], name: string) =>
  list.find((x) => nameKey(x.name) === nameKey(name))
