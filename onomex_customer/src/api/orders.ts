import type { OrderStatus, OrderType } from '@onomex/shared';
import api from './client';

export interface OrderItem {
    itemId: string;
    quantity: number;
}

export interface PlaceOrderPayload {
    restaurantId: string;
    outletId?: string;
    tableId: string;
    orderType?: OrderType;
    customerId?: string;
    customerSessionId: string;
    notes?: string;
    items: OrderItem[];
}

export interface Order {
    id: string;
    restaurantId: string;
    outletId?: string | null;
    tableId: string | { id: string; table_number: number };
    table?: { id: string; table_number: number };
    orderType?: OrderType;
    status: OrderStatus;
    notes?: string;
    items: Array<{
        name: string;
        quantity: number;
        unit_price?: number;
        unitPrice?: number;
    }>;
    payment?: {
        id: string;
        status: 'Pending' | 'Paid' | 'Refunded' | 'Failed';
        method: string;
        amount: number;
    } | null;
    customerId?: string;
    customer_session_id?: string | null;
    subtotal: number;
    tax: number;
    total: number;
    createdAt: string;
}

export const placeOrder = (payload: PlaceOrderPayload) =>
    api.post<Order>('/orders', payload).then(r => r.data);

export const getOrder = (id: string) =>
    api.get<Order>(`/orders/${id}`).then(r => r.data);

export const updateOrderTable = (id: string, tableId: string) =>
    api.patch<Order>(`/orders/${id}/table`, { tableId }).then(r => r.data);

export const cancelOrder = (id: string) =>
    api.patch<Order>(`/orders/${id}/cancel`).then(r => r.data);

export const checkSession = (
    restaurantId: string,
    tableId: string,
    outletId?: string,
) =>
    api
        .get<{ id: string; status: string }>('/orders/check-session', {
            params: {
                restaurantId,
                tableId,
                ...(outletId ? { outletId } : {}),
            },
        })
        .then(r => r.data);
