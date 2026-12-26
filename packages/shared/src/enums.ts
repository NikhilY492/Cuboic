export const UserRole = {
  Admin: 'Admin',
  Owner: 'Owner',
  Manager: 'Manager',
  Captain: 'Captain',
  Cashier: 'Cashier',
  Waiter: 'Waiter',
  Kitchen: 'Kitchen',
  Staff: 'Staff',
} as const;
export type UserRole = (typeof UserRole)[keyof typeof UserRole];

export const OrderStatus = {
  Pending: 'Pending',
  Confirmed: 'Confirmed',
  Preparing: 'Preparing',
  Ready: 'Ready',
  Assigned: 'Assigned',
  Delivered: 'Delivered',
  Cancelled: 'Cancelled',
} as const;
export type OrderStatus = (typeof OrderStatus)[keyof typeof OrderStatus];

export const OrderType = {
  DineIn: 'DineIn',
  Takeaway: 'Takeaway',
} as const;
export type OrderType = (typeof OrderType)[keyof typeof OrderType];

export const RobotStatus = {
  Idle: 'Idle',
  Assigned: 'Assigned',
  Delivering: 'Delivering',
  Returning: 'Returning',
  Charging: 'Charging',
  Error: 'Error',
} as const;
export type RobotStatus = (typeof RobotStatus)[keyof typeof RobotStatus];

export const RobotMode = {
  Automatic: 'Automatic',
  Manual: 'Manual',
  Stopped: 'Stopped',
} as const;
export type RobotMode = (typeof RobotMode)[keyof typeof RobotMode];

export const DeliveryStatus = {
  InTransit: 'InTransit',
  Completed: 'Completed',
  Cancelled: 'Cancelled',
} as const;
export type DeliveryStatus = (typeof DeliveryStatus)[keyof typeof DeliveryStatus];

export const PaymentStatus = {
  Pending: 'Pending',
  Paid: 'Paid',
  Refunded: 'Refunded',
  Failed: 'Failed',
} as const;
export type PaymentStatus = (typeof PaymentStatus)[keyof typeof PaymentStatus];

export const PaymentMethod = {
  Cash: 'Cash',
  Card: 'Card',
  UPI: 'UPI',
  Gateway: 'Gateway',
} as const;
export type PaymentMethod = (typeof PaymentMethod)[keyof typeof PaymentMethod];

export const PaymentStrategy = {
  PayPerOrder: 'PayPerOrder',
  PayAtEnd: 'PayAtEnd',
} as const;
export type PaymentStrategy = (typeof PaymentStrategy)[keyof typeof PaymentStrategy];

export const TableSessionStatus = {
  Active: 'Active',
  Closed: 'Closed',
  Expired: 'Expired',
} as const;
export type TableSessionStatus =
  (typeof TableSessionStatus)[keyof typeof TableSessionStatus];

export const PrinterType = {
  KITCHEN: 'KITCHEN',
  BILL: 'BILL',
  BAR: 'BAR',
} as const;
export type PrinterType = (typeof PrinterType)[keyof typeof PrinterType];

export const ConnectionType = {
  LAN: 'LAN',
  USB: 'USB',
} as const;
export type ConnectionType = (typeof ConnectionType)[keyof typeof ConnectionType];

export const StockTransactionType = {
  StockIn: 'StockIn',
  StockOut: 'StockOut',
  Wastage: 'Wastage',
  Spoilage: 'Spoilage',
  Correction: 'Correction',
} as const;
export type StockTransactionType =
  (typeof StockTransactionType)[keyof typeof StockTransactionType];

export const AlertSeverity = {
  INFO: 'INFO',
  WARNING: 'WARNING',
  CRITICAL: 'CRITICAL',
} as const;
export type AlertSeverity = (typeof AlertSeverity)[keyof typeof AlertSeverity];

export const Permission = {
  ManageOrders: 'ManageOrders',
  CancelOrders: 'CancelOrders',
  ModifyOrders: 'ModifyOrders',
  SettlePayments: 'SettlePayments',
  DispatchRobots: 'DispatchRobots',
  ManageMenu: 'ManageMenu',
  ManageInventory: 'ManageInventory',
  ManagePrinters: 'ManagePrinters',
  ManageStaff: 'ManageStaff',
  ManageSettings: 'ManageSettings',
  ViewAnalytics: 'ViewAnalytics',
  ViewAudits: 'ViewAudits',
} as const;
export type Permission = (typeof Permission)[keyof typeof Permission];

const ALL_TENANT_PERMISSIONS: Permission[] = Object.values(Permission);

export const ROLE_DEFAULT_PERMISSIONS: Record<UserRole, Permission[]> = {
  Admin: ALL_TENANT_PERMISSIONS,
  Owner: ALL_TENANT_PERMISSIONS,
  Manager: ALL_TENANT_PERMISSIONS,
  Captain: [
    Permission.ManageOrders,
    Permission.CancelOrders,
    Permission.ModifyOrders,
    Permission.SettlePayments,
    Permission.DispatchRobots,
    Permission.ManageMenu,
    Permission.ViewAnalytics,
  ],
  Cashier: [
    Permission.ManageOrders,
    Permission.ModifyOrders,
    Permission.SettlePayments,
  ],
  Waiter: [Permission.ManageOrders, Permission.DispatchRobots],
  Kitchen: [Permission.ManageOrders],
  Staff: [Permission.ManageOrders, Permission.DispatchRobots],
};

export const STAFF_EXPANDED_ROLES: UserRole[] = [
  UserRole.Owner,
  UserRole.Manager,
  UserRole.Captain,
  UserRole.Cashier,
  UserRole.Waiter,
  UserRole.Kitchen,
  UserRole.Staff,
];
