/** `/menu/admin` returns base values plus this outlet's override; apply it. */
export function forOutlet<T extends { price: number; is_available?: boolean }>(
  item: T & { outletOverrides?: Array<{ price?: number | null; isAvailable?: boolean | null }> }
): T {
  const override = item.outletOverrides?.[0]
  return {
    ...item,
    price: override?.price ?? item.price,
    is_available: override?.isAvailable ?? item.is_available ?? true,
  }
}
