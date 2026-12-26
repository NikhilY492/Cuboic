# Onomex

Onomex is an autonomous robot food-delivery and restaurant-operations platform. It coordinates guest and customer table ordering, kitchen preparation, venue inventory, billing, and autonomous robot cabinet dispatches across a restaurant's outlets.

## Language

### Tenancy & Locations

**Restaurant**:
The top-level brand or business tenant that owns shared catalog concepts (**Category**, **MenuItem**, **Ingredient**, **Recipe**), brand defaults (currency, country code), and operates one or more **Outlet**s.
_Avoid_: Store, Branch (when referring to the brand)

**Outlet**:
A physical dining venue or branch belonging to a **Restaurant** (with its own geofence and timezone) that owns operational resources (**Table**, **InventoryItem**, **Robot**, **Printer**, **Order**).
_Avoid_: Branch, Store, Location

**Table**:
A physical dining station (or the designated **Takeaway** counter) within an **Outlet** where **Order**s are placed and **RobotDispatch**es are received.

### People & Access

**Staff User**:
An authenticated employee or operator acting on behalf of a **Restaurant** or **Outlet** under a base role and optional **CustomRole**.
_Avoid_: Account, Employee, Member

**CustomRole**:
A **Restaurant**-defined set of authorization permissions assigned to a **Staff User**, kept strictly separate from UI layout preferences.

**Customer**:
A known diner identified by phone number within a single **Restaurant**'s history.
_Avoid_: Client, User, Buyer

**Guest**:
An anonymous diner placing an **Order** at a **Table** without identifying as a **Customer**.
_Avoid_: Anonymous user, Walk-in (when ambiguous)

### Dining, Kitchen & Billing

**TableSession**:
A single server-managed dining visit at a **Table** that groups one or more **DineIn** **Order**s and closes once all non-cancelled **Order**s are both `Delivered` and settled via **Payment** (or upon expiry).
_Avoid_: Customer session, Visit, Tab

**Order**:
A request for food and beverages placed at an **Outlet**, composed of one or more **OrderItem**s and progressing through preparation to fulfillment (`Pending -> Confirmed -> Preparing -> Ready -> Assigned -> Delivered`, or `Cancelled`); item composition becomes immutable once `Preparing` or paid.
_Avoid_: Ticket (when referring to the whole order), Bill

**OrderItem**:
A single line item within an **Order** specifying a **MenuItem**, quantity, unit price, and item-level delivery status.

**OrderType**:
The fulfillment mode of an **Order**: either **DineIn** (served at a **Table**, grouped in a **TableSession**) or **Takeaway** (collected at the counter, settled per **Order**).
_Avoid_: Delivery (as an order type)

**Payment**:
The settlement record tied 1:1 to an **Order** capturing amount, method (`Cash`, `Card`, `UPI`, or `Gateway`), and status (`Pending`, `Paid`, `Refunded`, or `Failed`).

**PlatformFee**:
A per-**Order** service charge assessed on qualifying **Order**s and voided if the **Order** is cancelled.

**KOT**:
A Kitchen Order Ticket printed or displayed for kitchen staff when an **Order** enters preparation.
_Avoid_: Receipt, Bill

**Receipt**:
A payment and tax invoice issued only upon payment settlement for an **Order** or **TableSession**.
_Avoid_: KOT, Ticket

### Inventory & Fulfillment

**Category**:
A **Restaurant**-level grouping used to organize **MenuItem**s on the dining and POS menus.

**MenuItem**:
A sellable food or beverage dish defined by a **Restaurant**, optionally linked to a **Recipe**, with optional per-**Outlet** availability and price overrides.

**Ingredient**:
A **Restaurant**-level canonical ingredient definition referenced by **Recipe**s and mapped to each **Outlet**'s local **InventoryItem**.

**Recipe**:
The bill of materials specifying the **Ingredient** quantities consumed when one unit of a **MenuItem** is prepared.

**InventoryItem**:
A tracked stock ledger for an **Ingredient** (or standalone supply) maintained at a specific **Outlet**, separating on-hand and reserved quantities with movements recorded as **StockTransaction**s.

**StockTransaction**:
An immutable ledger entry recording a change to an **InventoryItem**'s quantity (`StockIn`, `StockOut` on preparation, `Wastage` on post-prep cancellation, `Spoilage`, or `Correction`).

**Printer**:
A kitchen, bar, or billing printing device registered at an **Outlet** (routed via **LAN** or **USB**) that produces idempotent **KOT**s and **Receipt**s.

**Robot**:
An autonomous mobile delivery unit assigned to an **Outlet**, equipped with numbered **Cabinet**s that carry **Order**s to **Table**s.

**Cabinet**:
A numbered compartment on a **Robot** assigned to hold one or more **Order**s for a **Table** stop during a **RobotDispatch**.

**RobotDispatch**:
An autonomous **Robot** trip carrying `Ready` **Order**s in its **Cabinet**s to one or more **Table** stops within an **Outlet** (`Assigned -> Delivering -> Returning -> Idle`), releasing **Cabinet**s and reverting undelivered **Order**s to `Ready` if aborted.
_Avoid_: Delivery, Robot run
