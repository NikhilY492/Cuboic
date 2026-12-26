# 0001: Two-tier Restaurant and Outlet tenancy

We model **Restaurant** as the brand-level tenant (owning shared `Category`, `MenuItem`, `Recipe`, `Customer`, and `CustomRole` definitions) and **Outlet** as the physical venue (owning operational entities: `Table`, `TableSession`, `Order`, `InventoryItem`, `Robot`, `Printer`, and venue-scoped `Staff User` assignments). Previously, `onomex_backend` scoped orders, tables, and robots to `Restaurant` while scoping `InventoryItem` to `Outlet`, forcing `InventoryConsumptionService` to match ingredients across outlets by string name, while `onomex_customer` and `onomex_mobile` omitted `Outlet` entirely.

## Considered Options

- **Collapse `Outlet` and treat every `Restaurant` as one physical venue**: Simpler schema, but blocks multi-branch brands from sharing a menu/catalog or viewing cross-outlet analytics.
- **Duplicate `MenuItem` and `Recipe` per `Outlet`**: Avoids cross-outlet inventory resolution, but duplicates menu and recipe maintenance across every branch.

## Consequences

- Operational queries, Socket.IO rooms, and authorization checks must enforce both `restaurantId` and `outletId` boundaries.
- `onomex_customer` (QR URLs) and `onomex_mobile` must become `Outlet`-aware alongside `onomex_desktop`.
- Recipe-to-inventory resolution needs an explicit mapping (rather than matching `InventoryItem.name` strings) so multi-outlet stock deductions remain deterministic.
