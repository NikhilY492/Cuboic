# 0003: Canonical Ingredient catalog and Outlet menu overrides

**Recipe** ingredients reference a **Restaurant**-level canonical **Ingredient**, which each **Outlet** maps to its local **InventoryItem** stock ledger, while **MenuItem** keeps **Restaurant**-level definitions with optional per-**Outlet** availability and price overrides. Previously, `RecipeIngredient` pointed directly to a single outlet's `InventoryItem.id`, forcing `InventoryConsumptionService` to resolve ingredients across outlets by matching `InventoryItem.name` strings and causing `InventoryForecastService` to silently skip recipes pointing at another outlet's stock row.

## Considered Options

- **Duplicate `MenuItem` and `Recipe` per `Outlet`**: Avoids cross-outlet resolution, but multiplies catalog and recipe maintenance linearly with every new outlet.
- **Keep string-name matching on `InventoryItem.name`**: Requires no schema change, but breaks silently whenever an outlet renames or formats an inventory item slightly differently.

## Consequences

- `RecipeIngredient` links to a canonical `Ingredient`, and `InventoryItem` carries an optional `ingredientId` per `Outlet`.
- Adding a new `Outlet` requires mapping its `InventoryItem`s to the `Restaurant`'s canonical `Ingredient`s before automated recipe deduction applies there.
- Menu queries at an `Outlet` resolve base `MenuItem` attributes merged with any `OutletMenuItem` override (`isAvailable`, `price`).
