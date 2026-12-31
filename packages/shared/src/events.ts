export const SocketEvents = {
  OrderNew: 'order:new',
  OrderUpdated: 'order:updated',
  OrderPrintKot: 'order:print_kot',
  OrderPrintReceipt: 'order:print_receipt',
  DeliveryStarted: 'delivery:started',
  DeliveryUpdated: 'delivery:updated',
  DeliveryCancelled: 'delivery:cancelled',
  MenuItem86d: 'menuItem86d',
  InventoryUpdated: 'inventory:updated',
  CallCaptain: 'callCaptain',
  TelemetryUpdate: 'telemetry_update',
  RobotUpdated: 'robot:updated',
} as const;
export type SocketEventName = (typeof SocketEvents)[keyof typeof SocketEvents];

export const SocketRooms = {
  restaurant: (restaurantId: string): string => `restaurant:${restaurantId}`,
  outlet: (outletId: string): string => `outlet:${outletId}`,
  order: (orderId: string): string => `order:${orderId}`,
  robot: (robotId: string): string => `robot:${robotId}`,
} as const;
