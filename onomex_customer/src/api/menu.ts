import api from './client';

export interface Category {
    id: string;
    name: string;
    display_order: number;
}

export interface MenuItem {
    id: string;
    name: string;
    description: string;
    price: number;
    categoryId: string;
    image_url?: string;
    is_available: boolean;
}

export interface Restaurant {
    id: string;
    name: string;
    slug?: string;
    paymentStrategy?: 'PayPerOrder' | 'PayAtEnd';
    activeOutletId?: string | null;
    settings?: { tax_percentage: number };
    tables?: Array<{
        id: string;
        outletId?: string | null;
        table_number: string;
        is_active?: boolean;
        is_occupied?: boolean;
    }>;
    latitude?: number | null;
    longitude?: number | null;
    geofenceEnabled?: boolean;
    geofenceRadius?: number;
}

export const getRestaurant = (id: string, outletId?: string) =>
    api
        .get<Restaurant>(`/restaurants/${id}`, {
            params: outletId ? { outletId } : undefined,
        })
        .then(r => r.data);

export const getCategories = (restaurantId: string) =>
    api.get<Category[]>('/categories', { params: { restaurantId } }).then(r => r.data);

export const getMenuItems = (
    restaurantId: string,
    categoryId?: string,
    outletId?: string,
) =>
    api
        .get<MenuItem[]>('/menu', {
            params: {
                restaurantId,
                ...(categoryId ? { categoryId } : {}),
                ...(outletId ? { outletId } : {}),
            },
        })
        .then(r => r.data);
