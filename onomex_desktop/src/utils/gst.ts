interface TaxedOrder {
  subtotal?: number
  tax?: number
  total?: number
  totalAmount?: number
}

/** Tax as charged by the server; a report must never re-derive it from a fixed rate. */
export function orderTax(o: TaxedOrder) {
  const total = Number(o.total ?? o.totalAmount ?? 0)
  const gst = Number(o.tax ?? 0)
  return { taxable: Number(o.subtotal ?? total - gst), gst, total }
}

// Paise rounding makes the derived rate of a small bill slightly off, so snap
// to the nearest 0.5% whenever that reproduces the tax charged.
function rateOf(taxable: number, gst: number) {
  if (taxable <= 0) return 0
  const exact = (gst / taxable) * 100
  const snapped = Math.round(exact * 2) / 2
  return Math.abs((taxable * snapped) / 100 - gst) <= 0.011
    ? snapped
    : Math.round(exact * 100) / 100
}

export function gstByRate(orders: TaxedOrder[]) {
  const rates = new Map<number, { rate: number; taxable: number; gst: number }>()
  for (const o of orders) {
    const { taxable, gst } = orderTax(o)
    const rate = rateOf(taxable, gst)
    const row = rates.get(rate) ?? { rate, taxable: 0, gst: 0 }
    row.taxable += taxable
    row.gst += gst
    rates.set(rate, row)
  }
  const round = (n: number) => Number(n.toFixed(2))
  return [...rates.values()]
    .sort((a, b) => a.rate - b.rate)
    .map((r) => ({ rate: r.rate, taxable: round(r.taxable), gst: round(r.gst) }))
}

/** Same lookup order as OrdersService.getTaxRatePercent on the server. */
export function taxRateFrom(settings: any): number {
  const pay = settings?.paymentSettings ?? {}
  const ord = settings?.orderSettings ?? {}
  const rate = Number(pay.taxRate ?? pay.gstRate ?? ord.taxRate ?? ord.gstRate ?? 0)
  return Number.isFinite(rate) && rate >= 0 ? rate : 0
}
