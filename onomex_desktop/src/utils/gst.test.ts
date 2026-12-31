import { describe, expect, it } from 'vitest'
import { gstByRate, orderTax, taxRateFrom } from './gst'

describe('GST figures', () => {
  const orders = [
    { subtotal: 100, tax: 5, total: 105 },
    { subtotal: 200, tax: 10, total: 210 },
    { subtotal: 100, tax: 18, total: 118 },
    { subtotal: 50, tax: 0, total: 50 },
  ]
  it('uses the tax actually charged', () => {
    expect(orderTax(orders[2])).toEqual({ taxable: 100, gst: 18, total: 118 })
    expect(orderTax({ total: 50 })).toEqual({ taxable: 50, gst: 0, total: 50 })
  })
  it('groups by rate', () => {
    expect(gstByRate(orders)).toEqual([
      { rate: 0, taxable: 50, gst: 0 },
      { rate: 5, taxable: 300, gst: 15 },
      { rate: 18, taxable: 100, gst: 18 },
    ])
  })
  it('rounding on small bills does not invent rates', () => {
    expect(gstByRate([{ subtotal: 33, tax: 1.65, total: 34.65 }, { subtotal: 0.99, tax: 0.05, total: 1.04 }])).toHaveLength(1)
  })
  it('reads the rate in the same order as the server', () => {
    expect(taxRateFrom({ paymentSettings: { gstRate: 5 }, orderSettings: { taxRate: 9 } })).toBe(5)
    expect(taxRateFrom({ orderSettings: { taxRate: 9 } })).toBe(9)
    expect(taxRateFrom(null)).toBe(0)
  })
})
