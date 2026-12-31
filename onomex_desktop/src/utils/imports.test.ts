import { describe, expect, it } from 'vitest'
import { planInventoryImport, planMenuImport } from './imports'

describe('planInventoryImport', () => {
  const stock: any[] = [{ id: 'i1', name: 'Rice', unit: 'kg', currentStock: 10 }]
  it('updates known items, creates new ones and logs changed counts', () => {
    const plan = planInventoryImport(
      [
        { Name: ' rice ', ReorderPoint: 3, CurrentStock: 12 },
        { Name: 'Ghee', Unit: 'L', CurrentStock: 2, CostPerUnit: 500 },
      ],
      stock,
      'out1',
    )
    expect(plan.updates).toEqual([{ id: 'i1', data: { reorderLevel: 3 } }])
    expect(plan.counts).toEqual([{ id: 'i1', countedStock: 12 }])
    expect(plan.creates).toEqual([
      { outletId: 'out1', name: 'Ghee', unit: 'L', category: 'General', currentStock: 2, costPerUnit: 500 },
    ])
  })
  it('an unchanged count is not logged', () => {
    expect(planInventoryImport([{ Name: 'Rice', CurrentStock: 10 }], stock, 'o').counts).toEqual([])
  })
  it.each([
    [[{ Name: 'Rice', CostPerUnit: 'abc' }], /Row 2.*CostPerUnit/],
    [[{ Name: 'Rice', CurrentStock: -1 }], /Row 2.*CurrentStock/],
    [[{ Unit: 'kg' }], /Row 2.*Name/],
    [[{ Name: 'A' }, { Name: 'a' }], /Row 3.*twice/],
  ])('rejects %j before anything is sent', (rows, message) => {
    expect(() => planInventoryImport(rows, stock, 'o')).toThrow(message)
  })
})

describe('planMenuImport', () => {
  it('updates dishes by name and creates the rest', () => {
    const plan = planMenuImport(
      [
        { Dish: 'dosa', Category: 'Snacks', Price: 90 },
        { Dish: 'Idli', Category: 'Tiffin', Price: 40 },
      ],
      [{ id: 'm1', name: 'Dosa' }],
      [{ id: 'c1', name: 'snacks' }],
    )
    expect(plan.newCategories).toEqual(['Tiffin'])
    expect(plan.updates).toEqual([{ id: 'm1', price: 90, category: 'Snacks' }])
    expect(plan.creates).toEqual([{ name: 'Idli', price: 40, category: 'Tiffin' }])
  })
  it('rejects a new dish without a price', () => {
    expect(() => planMenuImport([{ Dish: 'Idli' }], [], [])).toThrow(/Row 2.*Price/)
  })
})
