import api from './client';

export interface Customer {
    id: string;
    restaurantId?: string;
    phone: string;
    name: string;
}

export const customersApi = {
    lookup: (phone: string, restaurantId?: string) =>
        api
            .get<{ customer: Customer | null; phone: string }>('/customers/lookup', {
                params: { phone, ...(restaurantId ? { restaurantId } : {}) },
            })
            .then(r => r.data),
    register: (phone: string, name: string, restaurantId?: string) =>
        api
            .post<Customer>('/customers/register', {
                phone,
                name,
                ...(restaurantId ? { restaurantId } : {}),
            })
            .then(r => r.data),
};
