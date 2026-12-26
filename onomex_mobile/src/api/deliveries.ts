import type { DeliveryStatus, RobotStatus } from '@onomex/shared';
import api from './client';

export interface DeliveryStop {
    orderId: string;
    tableId: string;
    cabinets: string[];
    status: string;
    sequence: number;
    deliveredAt?: string;
    delivered_at?: string;
}

export interface Delivery {
    id: string;
    robotId: string;
    outletId?: string | null;
    stops: DeliveryStop[];
    status: DeliveryStatus | string;
    createdAt: string;
}

export interface Robot {
    id: string;
    outletId?: string | null;
    name: string;
    status: RobotStatus;
    isOnline: boolean;
    battery: number;
    speed?: number;
    location: { x: number; y: number };
    cabinets: Array<{ id: string; status: 'Free' | 'Occupied' }>;
    mode: string;
    currentDeliveryId?: string | null;
}

export interface CreateDeliveryStop {
    orderId: string;
    tableId: string;
    cabinets: string[];
    sequence: number;
}

export interface CreateDeliveryPayload {
    restaurantId: string;
    outletId?: string;
    robotId: string;
    stops: CreateDeliveryStop[];
}

export const deliveriesApi = {
    findAll: (restaurantId: string, outletId?: string) =>
        api
            .get<Delivery[]>('/deliveries', {
                params: { restaurantId, ...(outletId ? { outletId } : {}) },
            })
            .then(r => r.data),

    findActive: (restaurantId: string, outletId?: string) =>
        api
            .get<Delivery[]>('/deliveries/active', {
                params: { restaurantId, ...(outletId ? { outletId } : {}) },
            })
            .then(r => r.data),

    create: (payload: CreateDeliveryPayload) =>
        api.post<Delivery>('/deliveries', payload).then(r => r.data),

    confirmStop: (deliveryId: string, stopIndex: number) =>
        api.patch<Delivery>(`/deliveries/${deliveryId}/stops/${stopIndex}/confirm`).then(r => r.data),

    completeReturn: (deliveryId: string) =>
        api.patch(`/deliveries/${deliveryId}/complete-return`).then(r => r.data),

    cancel: (deliveryId: string, reason?: string) =>
        api.patch<Delivery>(`/deliveries/${deliveryId}/cancel`, { reason }).then(r => r.data),
};

export const robotsApi = {
    findAll: (restaurantId: string, outletId?: string) =>
        api
            .get<Robot[]>('/robots', {
                params: { restaurantId, ...(outletId ? { outletId } : {}) },
            })
            .then(r => r.data),

    findOne: (id: string) =>
        api.get<Robot>(`/robots/${id}`).then(r => r.data),

    completeReturn: (id: string) =>
        api.patch(`/robots/${id}/complete-return`).then(r => r.data),
};
