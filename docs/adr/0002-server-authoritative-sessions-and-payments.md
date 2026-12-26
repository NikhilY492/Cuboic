# 0002: Server-authoritative sessions and settlement-gated payments

`TableSession` is the sole server-side boundary for grouping a dining visit, `onomex_customer` browser clients cannot transition an `Order` to `Paid` without a verified payment gateway or `Staff User` (`Cashier`) confirmation, and **Receipt** printing is gated on payment settlement (while **KOT** printing triggers on kitchen preparation). Previously, `OrdersService` coalesced server `TableSession` with a client-generated `customer_session_id`, `CheckoutPage.tsx` trusted client-supplied `paymentStatus: 'Paid'`, and `PrintersService` printed tax receipts immediately on `order.created` even in `PayAtEnd` mode.

## Considered Options

- **Keep client-trusted `Paid` status for frictionless QR checkout**: Zero gateway integration overhead, but allows unauthenticated clients to forge paid orders and bypass settlement.
- **Print receipts on `order.created`**: Simple single-hook behavior, but produces premature tax invoices for unpaid or `PayAtEnd` orders that may still be modified or merged.

## Consequences

- Any client-provided UUID (`customer_session_id`) may only identify an anonymous **Guest** token, never define billing/session grouping.
- Online customer self-checkout requires a server-verified payment gateway callback/webhook (or `PayAtEnd` counter settlement) before marking `Payment.status = Paid`.
- Thermal **Receipt** printing must move from the `order.created` event to payment settlement.
