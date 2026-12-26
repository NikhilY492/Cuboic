import type {
  ConnectionType,
  DeliveryStatus,
  OrderStatus,
  OrderType,
  PaymentMethod,
  PaymentStatus,
  PaymentStrategy,
  PrinterType,
  RobotMode,
  RobotStatus,
  TableSessionStatus,
  UserRole,
} from './enums';

export interface OrderItemContract {
  id?: string;
  orderId?: string;
  menuItemId: string;
  /** Legacy alias kept during migration; prefer menuItemId */
  itemId?: string;
  name: string;
  unitPrice: number;
  quantity: number;
  isDelivered?: boolean;
}

export interface PaymentContract {
  id: string;
  orderId: string;
  amount: number;
  method: PaymentMethod | string;
  status: PaymentStatus;
  transactionId?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface TableContract {
  id: string;
  restaurantId: string;
  outletId?: string | null;
  tableNumber: string;
  table_number?: string;
  isActive: boolean;
  is_active?: boolean;
  isOccupied?: boolean;
  is_occupied?: boolean;
}

export interface TableSessionContract {
  id: string;
  restaurantId: string;
  outletId?: string | null;
  tableId: string;
  status: TableSessionStatus;
  lastActivityAt: string;
  closedAt?: string | null;
}

export interface CustomerContract {
  id: string;
  restaurantId?: string;
  phone: string;
  name: string;
}

export interface OrderContract {
  id: string;
  restaurantId: string;
  outletId?: string | null;
  tableId: string;
  sessionId?: string | null;
  customerId?: string | null;
  customerSessionId?: string;
  orderType: OrderType;
  items: OrderItemContract[];
  subtotal: number;
  tax: number;
  total: number;
  status: OrderStatus;
  notes?: string | null;
  version: number;
  kotPrinted: boolean;
  kotPrintedAt?: string | null;
  receiptPrinted?: boolean;
  receiptPrintedAt?: string | null;
  createdAt: string;
  updatedAt?: string;
  table?: TableContract;
  payment?: PaymentContract | null;
  customer?: CustomerContract | null;
}

export interface RobotCabinet {
  id: string;
  status: 'Free' | 'Occupied';
}

export interface RobotContract {
  id: string;
  restaurantId: string;
  outletId?: string | null;
  name: string;
  status: RobotStatus;
  mode: RobotMode;
  currentDeliveryId?: string | null;
  isOnline: boolean;
  lastSeen?: string | null;
  battery: number;
  speed?: number;
  location: { x: number; y: number };
  cabinets: RobotCabinet[];
}

export interface DeliveryStopContract {
  orderId: string;
  tableId: string;
  cabinets: string[];
  sequence: number;
  status: 'Pending' | 'Delivered' | 'Cancelled';
  deliveredAt?: string;
}

export interface RobotDispatchContract {
  id: string;
  restaurantId: string;
  outletId?: string | null;
  robotId: string;
  stops: DeliveryStopContract[];
  status: DeliveryStatus;
  createdAt: string;
  updatedAt: string;
}

export interface OutletContract {
  id: string;
  restaurantId: string;
  name: string;
  address?: string | null;
  contactNumber?: string | null;
  managerId?: string | null;
  timezone?: string;
  latitude?: number | null;
  longitude?: number | null;
  geofenceEnabled?: boolean;
  geofenceRadius?: number;
  isActive: boolean;
}

export interface RestaurantContract {
  id: string;
  name: string;
  description?: string | null;
  logoUrl?: string | null;
  isActive: boolean;
  paymentStrategy: PaymentStrategy;
  gstNumber?: string | null;
  currency: string;
  countryCode?: string;
}

export interface PrinterContract {
  id: string;
  restaurantId: string;
  outletId?: string | null;
  name: string;
  type: PrinterType;
  connectionType: ConnectionType;
  ipAddress?: string | null;
  port: number;
  isEnabled: boolean;
}

export interface StaffUserContract {
  id: string;
  restaurantId?: string | null;
  outletId?: string | null;
  name: string;
  userId: string;
  role: UserRole;
  customRoleId?: string | null;
  permissions?: string[];
  dashboardConfig?: string[];
  isActive: boolean;
}
