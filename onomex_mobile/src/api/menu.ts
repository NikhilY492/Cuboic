import api, { BASE_URL } from './client';
import * as SecureStore from 'expo-secure-store';

export interface MenuItem {
    id: string;
    restaurantId: string;
    categoryId: string;
    name: string;
    description?: string;
    price: number;
    image_url?: string;
    is_available: boolean;
    display_order: number;
    outletOverrides?: Array<{ price?: number | null; isAvailable?: boolean | null }>;
}

/** `/menu/admin` returns base values plus this outlet's override; apply it. */
export function forOutlet(item: MenuItem): MenuItem {
    const override = item.outletOverrides?.[0];
    return {
        ...item,
        price: override?.price ?? item.price,
        is_available: override?.isAvailable ?? item.is_available,
    };
}

export interface Category {
    id: string;
    name: string;
    display_order: number;
}

export interface CreateMenuItemPayload {
    restaurantId: string;
    categoryId: string;
    name: string;
    description?: string;
    price: number;
    image_url?: string;
    is_available?: boolean;
    display_order?: number;
}

export interface UpdateMenuItemPayload {
    categoryId?: string;
    name?: string;
    description?: string;
    price?: number;
    image_url?: string;
    is_available?: boolean;
    display_order?: number;
}

export const menuApi = {
    /** Fetch ALL items (including unavailable) — admin only */
    getAll: (restaurantId: string, outletId?: string | null) =>
        api.get<MenuItem[]>('/menu/admin', { params: { restaurantId, ...(outletId ? { outletId } : {}) } }).then(r => r.data),

    /** Fetch categories for this restaurant */
    getCategories: (restaurantId: string) =>
        api.get<Category[]>('/categories', { params: { restaurantId } }).then(r => r.data),

    /** Create a new menu item */
    createItem: (payload: CreateMenuItemPayload) =>
        api.post<MenuItem>('/menu', payload).then(r => r.data),

    /** Update an existing menu item */
    updateItem: (id: string, payload: UpdateMenuItemPayload) =>
        api.put<MenuItem>(`/menu/${id}`, payload).then(r => r.data),

    bulkUpdate: (restaurantId: string, updates: Array<{ id: string; data: Partial<UpdateMenuItemPayload> }>) =>
        api.patch(`/menu/bulk`, updates, { params: { restaurantId } }).then(r => r.data),

    toggleAvailability: (id: string, is_available: boolean) =>
        api.patch<MenuItem>(`/menu/${id}/toggle`, { is_available }).then(r => r.data),

    /** Create a new category for this restaurant */
    createCategory: (restaurantId: string, name: string): Promise<Category> =>
        api.post<Category>('/categories', { restaurantId, name }).then(r => r.data),

    /**
     * Upload an image file and return its public URL.
     * @param uri - local file URI from expo-image-picker
     * @param mimeType - e.g. 'image/jpeg'
     */
    uploadImage: async (uri: string, mimeType: string = 'image/jpeg'): Promise<string> => {
        const filename = uri.split('/').pop() ?? `upload_${Date.now()}.jpg`;
        const form = new FormData();
        form.append('file', {
            uri,
            name: filename,
            type: mimeType,
        } as any);

        const token = await SecureStore.getItemAsync('access_token');
        const response = await fetch(`${BASE_URL}/upload/image`, {
            method: 'POST',
            body: form,
            headers: {
                'Authorization': `Bearer ${token}`,
            },
        });

        if (!response.ok) {
            const errText = await response.text();
            console.error('Upload error details:', errText);
            throw new Error('Upload failed');
        }

        const data = await response.json();
        return data.url;
    },
};

