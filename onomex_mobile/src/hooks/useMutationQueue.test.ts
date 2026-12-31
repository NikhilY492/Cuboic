/* Each test loads a fresh copy of the modules, as if the app had just started. */
const mockDisk: Record<string, string> = {};
const mockApi = { updateStatus: jest.fn(), updateOrderItems: jest.fn(), mergeOrders: jest.fn() };
const mockNet = { listeners: [] as Array<(s: any) => void> };

jest.mock('expo-secure-store', () => ({
    getItemAsync: jest.fn(async (k: string) => mockDisk[k] ?? null),
    setItemAsync: jest.fn(async (k: string, v: string) => { mockDisk[k] = v; }),
}));
jest.mock('@react-native-community/netinfo', () => ({
    __esModule: true,
    default: { addEventListener: (fn: any) => { mockNet.listeners.push(fn); return () => {}; } },
}));
jest.mock('../api/orders', () => ({ ordersApi: mockApi }));

jest.setTimeout(20_000); // loading the app modules afresh is slow the first time

const KEY = 'onomex_mutation_queue';
const stored = () => JSON.parse(mockDisk[KEY] ?? '[]');
const httpError = (status: number, message = 'no') => Object.assign(new Error('http'), { response: { status, data: { message } } });
const flush = (act: any) => act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });

function start() {
    jest.resetModules();
    const { renderHook, act } = require('@testing-library/react-native/pure');
    const { Alert } = require('react-native');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { useMutationQueue } = require('./useMutationQueue');
    const mount = () => renderHook(() => useMutationQueue()).result;
    return { act, alert, mount };
}
const saved = (over = {}) => ({
    id: 'old', type: 'UPDATE_STATUS', payload: { orderId: 'o0', status: 'Ready' }, version: 1, timestamp: Date.now(), retries: 0, ...over,
});

beforeEach(() => {
    jest.clearAllMocks();
    Object.keys(mockDisk).forEach(k => delete mockDisk[k]);
    mockNet.listeners = [];
    mockApi.updateStatus.mockReset().mockResolvedValue({ version: 2 });
});

describe('mobile offline queue', () => {
    it('sends a change made right before draining', async () => {
        const { act, mount } = start();
        const q = mount();
        await flush(act);
        await act(async () => {
            const m = q.current.enqueue('UPDATE_STATUS', { orderId: 'o1', status: 'Ready' }, 1);
            await q.current.drain(m.id);
        });
        expect(mockApi.updateStatus).toHaveBeenCalledWith('o1', 'Ready', 1);
        expect(stored()).toEqual([]);
    });

    it('sends changes left over from the last run', async () => {
        mockDisk[KEY] = JSON.stringify([saved()]);
        const { act, mount } = start();
        mount();
        await flush(act);
        expect(mockApi.updateStatus).toHaveBeenCalledWith('o0', 'Ready', 1);
        expect(stored()).toEqual([]);
    });

    it('two open screens do not erase each other’s changes', async () => {
        mockApi.updateStatus.mockRejectedValue(new Error('Network Error'));
        const { act, mount } = start();
        const a = mount(); const b = mount();
        await flush(act);
        await act(async () => {
            a.current.enqueue('UPDATE_STATUS', { orderId: 'o1', status: 'Ready' }, 1);
            b.current.enqueue('UPDATE_STATUS', { orderId: 'o2', status: 'Ready' }, 1);
        });
        await flush(act);
        expect(stored().map((m: any) => m.payload.orderId)).toEqual(['o1', 'o2']);
    });

    it('tells the caller about a version conflict', async () => {
        mockApi.updateStatus.mockRejectedValue(httpError(409));
        const { act, alert, mount } = start();
        const q = mount();
        await flush(act);
        await act(async () => {
            const m = q.current.enqueue('UPDATE_STATUS', { orderId: 'o1', status: 'Ready' }, 1);
            await expect(q.current.drain(m.id)).rejects.toThrow('STALE_VERSION');
        });
        expect(alert).not.toHaveBeenCalled();
        expect(stored()).toEqual([]);
    });

    it('drops a refused change and passes on the reason', async () => {
        mockApi.updateStatus.mockRejectedValue(httpError(400, 'Order is already delivered'));
        const { act, mount } = start();
        const q = mount();
        await flush(act);
        await act(async () => {
            const m = q.current.enqueue('UPDATE_STATUS', { orderId: 'o1', status: 'Ready' }, 1);
            await expect(q.current.drain(m.id)).rejects.toMatchObject({ rejected: true, message: 'Order is already delivered' });
        });
        expect(stored()).toEqual([]);
    });

    it.each([undefined, 401, 429])('keeps a change however often it fails with %s', async (status) => {
        mockApi.updateStatus.mockRejectedValue(status ? httpError(status) : new Error('Network Error'));
        const { act, mount } = start();
        const q = mount();
        await flush(act);
        await act(async () => {
            const m = q.current.enqueue('UPDATE_STATUS', { orderId: 'o1', status: 'Ready' }, 1);
            for (let i = 0; i < 5; i++) await q.current.drain(m.id).catch(() => {});
        });
        expect(stored()).toHaveLength(1);
    });

    it('says so when an old change is too old to send', async () => {
        mockDisk[KEY] = JSON.stringify([saved({ timestamp: Date.now() - 3_600_000 })]);
        const { act, alert, mount } = start();
        mount();
        await flush(act);
        expect(mockApi.updateStatus).not.toHaveBeenCalled();
        expect(alert).toHaveBeenCalledTimes(1);
        expect(stored()).toEqual([]);
    });

    it('two offline changes to one order do not conflict with each other', async () => {
        let version = 1;
        mockApi.updateStatus.mockImplementation(async (_id: string, _s: string, v: number) => {
            if (v !== version) throw httpError(409);
            return { version: ++version };
        });
        const { act, mount } = start();
        const q = mount();
        await flush(act);
        await act(async () => mockNet.listeners.forEach(fn => fn({ isConnected: false })));
        await act(async () => {
            q.current.enqueue('UPDATE_STATUS', { orderId: 'o1', status: 'Confirmed' }, 1);
            q.current.enqueue('UPDATE_STATUS', { orderId: 'o1', status: 'Ready' }, 1);
        });
        await flush(act);
        expect(mockApi.updateStatus).not.toHaveBeenCalled();
        await act(async () => mockNet.listeners.forEach(fn => fn({ isConnected: true })));
        await flush(act);
        expect(version).toBe(3);
        expect(stored()).toEqual([]);
    });
});
