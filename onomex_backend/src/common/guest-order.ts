/** Guests hold only an order id, so they never receive the customer record. */
export function toGuestOrder(order: any) {
  if (!order) return order;
  const { customer: _customer, ...guestOrder } = order;
  return guestOrder;
}
