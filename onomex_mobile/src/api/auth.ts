import api from './client';

export interface LoginPayload {
    userId: string;
    password: string;
}

export interface AuthUser {
    id: string;
    name: string;
    userid: string;
    role: string;
    restaurantId: string;
    outletId?: string | null;
    permissions?: string[];
    email?: string | null;
    phone?: string | null;
    image_url?: string | null;
    dashboard_config?: string[];
    // legacy alias used in some screens
    restaurant_id: string;
}

export interface LoginResponse {
    access_token: string;
    user: AuthUser;
}

export const login = (payload: LoginPayload) =>
    api.post<LoginResponse>('/auth/login', payload).then(r => {
        // Normalize field: backend returns restaurantId
        const user = r.data.user;
        // Ensure both aliases exist
        user.restaurant_id = user.restaurantId ?? user.restaurant_id;
        return r.data;
    });

export const getMe = () =>
    api.get<AuthUser>('/auth/me').then(r => {
        const user = r.data;
        user.restaurant_id = user.restaurantId ?? user.restaurant_id;
        return user;
    });

export const changePassword = (payload: any) =>
    api.patch('/auth/change-password', payload).then(r => r.data);

export const updateProfile = (payload: { email?: string; phone?: string; image_url?: string }) =>
    api.patch<AuthUser>('/auth/profile', payload).then(r => r.data);
