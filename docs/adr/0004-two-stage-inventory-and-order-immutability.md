# 0004: Two-stage inventory commitment and Order immutability

**Order** items become immutable once an **Order** enters `Preparing` or its **Payment** is `Paid` (add-ons become a new **Order** in the same **TableSession**), while **InventoryItem** stock follows a two-stage flow: reserved while `Pending`/`Confirmed`, committed as `StockOut` upon entering `Preparing`, and recorded as `Wastage` if cancelled after preparation begins. Previously, `OrdersService` deducted usable `currentStock` immediately on creation, allowed `updateItems` and `mergeOrders` to overwrite paid or in-flight orders across tables, and refunded cooked ingredients back into `currentStock` on cancellation.

## Considered Options

- **Immediate `StockOut` on order creation with `refundForOrder` on cancellation**: Simpler single-step accounting, but inflates usable stock counts when already-cooked dishes are cancelled and breaks down once `updateItems` mutates in-flight tickets.
- **Allow in-place editing of `Preparing` or `Paid` orders**: Convenient for ad-hoc POS tweaks, but corrupts kitchen KOT history, payment audit trails, and inventory reconciliation.

## Consequences

- `InventoryItem.reservedStock` must be incremented on `Order` creation and released/committed atomically on transition to `Preparing` or pre-prep `Cancelled`.
- `OrdersService.updateItems` and `OrdersService.mergeOrders` must reject `Paid` orders and orders at or beyond `Preparing`, and `mergeOrders` must enforce a shared `TableSession`.
- Post-prep cancellations write `Wastage` `StockTransaction`s rather than restoring usable stock.
