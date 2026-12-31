import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import api from '../../api/client';
import { menuApi } from '../../api/menu';
import { POSScreen } from './POSScreen';

jest.mock('../../api/client', () => ({
    __esModule: true,
    default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() },
    BASE_URL: '',
}));
jest.mock('expo-secure-store', () => ({}));
jest.mock('@expo/vector-icons', () => ({ Feather: () => null }));
jest.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { restaurantId: 'r1', outletId: 'out1' } }) }));
jest.mock('../../context/ThemeContext', () => ({ useTheme: () => ({ colors: {}, isDark: false }) }));
jest.mock('../../context/SocketContext', () => ({ useSocketEvent: () => {} }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));

const http = api as unknown as Record<'get' | 'post' | 'patch', jest.Mock>;
const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

beforeEach(() => {
    jest.clearAllMocks();
    http.get.mockImplementation(async (url: string) => ({
        data: url === '/menu/admin'
            ? [{ id: 'm1', name: 'Dosa', price: 100, is_available: true, categoryId: 'c', outletOverrides: [{ price: 120, isAvailable: null }] }]
            : url.includes('/tables')
              ? [{ id: 't1', table_number: '1', is_active: true }, { id: 'tk', table_number: 'Takeaway', is_active: true }]
              : [],
    }));
    http.post.mockResolvedValue({ data: { id: 'o1', items: [] } });
});

const order = async (where: string) => {
    render(<POSScreen />);
    fireEvent.press(await screen.findByText('Dosa'));
    fireEvent.press(screen.getByText(where));
    fireEvent.press(screen.getByText(/Place Order/i));
    await waitFor(() => expect(http.post).toHaveBeenCalled());
    return http.post.mock.calls[0];
};

it('a table order sends only fields the API accepts', async () => {
    expect(await order('T-1')).toEqual(['/orders', {
        restaurantId: 'r1', outletId: 'out1', orderType: 'DineIn', tableId: 't1', items: [{ itemId: 'm1', quantity: 1 }],
    }]);
});
it('a takeaway order has no table', async () => {
    const [, body] = await order('Takeaway');
    expect(body.orderType).toBe('Takeaway');
    expect(body).not.toHaveProperty('tableId');
});
it('shows this outlet’s price and does not list Takeaway as a table', async () => {
    render(<POSScreen />);
    expect(await screen.findByText('₹120')).toBeTruthy();
    expect(screen.queryByText('T-Takeaway')).toBeNull();
});
it('shows why the server refused the order', async () => {
    http.post.mockRejectedValue({ response: { data: { message: 'Dosa is unavailable' } } });
    await order('T-1');
    await waitFor(() => expect(alert).toHaveBeenCalledWith('Error', 'Dosa is unavailable'));
});
it('marks a dish unavailable through the real route', async () => {
    http.patch.mockResolvedValue({ data: {} });
    await menuApi.toggleAvailability('m1', false);
    expect(http.patch).toHaveBeenCalledWith('/menu/m1/toggle', { is_available: false });
});
