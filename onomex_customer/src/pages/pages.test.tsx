import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../api/client';
import { MenuPage } from './MenuPage';
import { OrderTrackerPage } from './OrderTrackerPage';

vi.mock('../api/client', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));
vi.mock('../hooks/useSocket', () => ({ useSocket: () => ({ current: null }) }));

const http = vi.mocked(api);
let orders: Record<string, any>;
let restaurant: any;

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    orders = {};
    restaurant = {
        id: 'r1', name: 'R', tables: [
            { id: 't1', table_number: '1', is_active: true },
            { id: 't2', table_number: '2', is_active: true },
        ],
    };
    http.get.mockImplementation(async (url: string) => {
        if (url.startsWith('/orders/check-session')) return { data: { id: 's1' } } as any;
        if (url.startsWith('/orders/')) return { data: orders[url.split('/')[2]] } as any;
        if (url.startsWith('/restaurants')) return { data: restaurant } as any;
        if (url.startsWith('/categories')) return { data: [{ id: 'c1', name: 'Mains', display_order: 1 }] } as any;
        return { data: [{ id: 'm1', name: 'Dosa', price: 100, categoryId: 'c1', is_available: true }] } as any;
    });
    http.patch.mockResolvedValue({ data: {} } as any);
    http.post.mockResolvedValue({ data: {} } as any);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const Where = () => {
    const l = useLocation();
    return <pre data-testid="where">{l.pathname + l.search + JSON.stringify(l.state)}</pre>;
};
const where = () => screen.getByTestId('where').textContent!;
const open = (url: string) => render(
    <MemoryRouter initialEntries={[url]}>
        <Where />
        <Routes>
            <Route path="/" element={<MenuPage />} />
            <Route path="/order/:orderId" element={<OrderTrackerPage />} />
            <Route path="/checkout" element={null} />
        </Routes>
    </MemoryRouter>,
);

describe('moving table with open orders', () => {
    const move = async (...ids: string[]) => {
        localStorage.setItem('onomex_active_orders', JSON.stringify(ids.map(id => ({ id, time: Date.now(), total: 1, itemCount: 1 }))));
        open('/?r=r1');
        fireEvent.click(await screen.findByText(/Dine-in/));
        fireEvent.click(await screen.findByText('Table 2'));
        fireEvent.click(await screen.findByText(/Yes, move/));
    };
    it('does not switch table and says so when the move fails', async () => {
        orders.o1 = { id: 'o1', status: 'Pending' };
        http.patch.mockRejectedValue(new Error('offline'));
        await move('o1');
        expect(await screen.findByRole('alert')).toBeTruthy();
        expect(where()).not.toContain('t=t2');
    });
    it('moves open orders and leaves finished ones alone', async () => {
        orders.o1 = { id: 'o1', status: 'Pending' };
        orders.o2 = { id: 'o2', status: 'Delivered' };
        await move('o1', 'o2');
        await waitFor(() => expect(where()).toContain('t=t2'));
        expect(http.patch.mock.calls).toEqual([['/orders/o1/table', { tableId: 't2' }]]);
    });
});

describe('location check before checkout', () => {
    it('keeps the cart and table chosen before the check', async () => {
        Object.assign(restaurant, { latitude: 9.9, longitude: 76.2, geofenceRadius: 25, geofenceEnabled: true });
        Object.defineProperty(navigator, 'geolocation', {
            configurable: true,
            value: { getCurrentPosition: (ok: any) => ok({ coords: { latitude: 9.9, longitude: 76.2 } }) },
        });
        localStorage.setItem('onomex_customer', JSON.stringify({ customer: { id: 'cu1', name: 'A' }, expiresAt: Date.now() + 60_000 }));
        open('/?r=r1&t=t1');
        fireEvent.click((await screen.findAllByRole('button', { name: /add/i }))[0]);
        fireEvent.click(screen.getByText('View Order'));
        fireEvent.click(await screen.findByText('Proceed to Payment'));
        await waitFor(() => expect(where()).toContain('/checkout'));
        expect(where()).toContain('"tableId":"t1"');
        expect(where()).toContain('"tableLabel":"Table 1"');
        expect(where()).toContain('"quantity":1');
    });
});

describe('order tracker', () => {
    const order = { id: 'o1', status: 'Pending', restaurantId: 'r1', tableId: 't1', table: { id: 't1', table_number: 1 }, items: [], subtotal: 1, tax: 0, total: 1, createdAt: new Date().toISOString() };
    const poll = () => act(async () => { await vi.advanceTimersByTimeAsync(10_000); });

    it('a dropped connection does not replace the order with an error', async () => {
        vi.useFakeTimers();
        orders.o1 = order;
        open('/order/o1');
        await act(async () => { await vi.advanceTimersByTimeAsync(0); });
        http.get.mockRejectedValueOnce(new Error('offline'));
        await poll();
        expect(screen.queryByText('Order not found.')).toBeNull();
        expect(screen.getByText('← Menu')).toBeTruthy();
    });
    it('recovers when the first load failed', async () => {
        vi.useFakeTimers();
        orders.o1 = order;
        http.get.mockRejectedValueOnce(new Error('offline'));
        open('/order/o1');
        await act(async () => { await vi.advanceTimersByTimeAsync(0); });
        expect(screen.getByText(/trying again/i)).toBeTruthy();
        await poll();
        expect(screen.getByText('← Menu')).toBeTruthy();
    });
    it('says not found only when the server says so', async () => {
        http.get.mockRejectedValue({ response: { status: 404 } });
        open('/order/nope');
        expect(await screen.findByText('Order not found.')).toBeTruthy();
    });
});
