import * as SecureStore from 'expo-secure-store';
import { ordersApi } from '../api/orders';

export type MutationType = 'UPDATE_STATUS' | 'UPDATE_ITEMS' | 'MERGE_ORDERS';

export interface QueuedMutation {
    id: string;
    type: MutationType;
    payload: any;
    timestamp: number;
    retries: number;
    version?: number;
}

/** The server refused the change (it will never succeed), with its reason as the message. */
export class MutationError extends Error {
    rejected = true;
}

const QUEUE_KEY = 'onomex_mutation_queue';
const MAX_SERVER_ERRORS = 3;
const STALE_TIMEOUT_MS = 1800000; // 30 mins
// Signed out, timed out or rate limited: the change itself is still fine
const RETRYABLE = [401, 408, 425, 429];

/*
 * One queue for the whole app. Several screens are mounted at once, so a copy
 * per screen would overwrite the others' changes in storage.
 */
let queue: QueuedMutation[] = [];
let loading: Promise<void> | null = null;
let saving: Promise<unknown> = Promise.resolve();
let running: Promise<void> | null = null;
const listeners = new Set<() => void>();
/** Changes whose caller is waiting for the result; the others are reported through `notify`. */
const awaited = new Set<string>();
const failures = new Map<string, Error>();
let notify: (error: Error) => void = () => {};

export const getQueue = () => queue;

export function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

export function onUnattendedFailure(handler: (error: Error) => void) {
    notify = handler;
}

function setQueue(next: QueuedMutation[]) {
    queue = next;
    listeners.forEach(fn => fn());
    // Never write before the stored queue was read, and keep the writes in order
    saving = Promise.all([load(), saving])
        .then(() => SecureStore.setItemAsync(QUEUE_KEY, JSON.stringify(queue)))
        .catch(err => console.error('Failed to save the offline queue', err));
}

export function load(): Promise<void> {
    loading ??= SecureStore.getItemAsync(QUEUE_KEY)
        .then(value => {
            const stored = value ? JSON.parse(value) : [];
            if (Array.isArray(stored) && stored.length > 0) {
                queue = [...stored, ...queue];
                listeners.forEach(fn => fn());
            }
        })
        .catch(() => {});
    return loading;
}

export function enqueue(type: MutationType, payload: any, version?: number): QueuedMutation {
    const body = JSON.stringify(payload);
    const duplicate = queue.find(m => m.type === type && JSON.stringify(m.payload) === body);
    if (duplicate) return duplicate;

    const mutation: QueuedMutation = {
        id: Date.now().toString() + Math.random().toString(),
        type,
        payload,
        timestamp: Date.now(),
        retries: 0,
        version,
    };
    setQueue([...queue, mutation]);
    return mutation;
}

function send(m: QueuedMutation) {
    switch (m.type) {
        case 'UPDATE_STATUS':
            return ordersApi.updateStatus(m.payload.orderId, m.payload.status, m.version);
        case 'UPDATE_ITEMS':
            return ordersApi.updateOrderItems(m.payload.orderId, m.payload.items, m.payload.notes, m.version);
        case 'MERGE_ORDERS':
            return ordersApi.mergeOrders(m.payload.targetOrderId, m.payload.sourceOrderIds, m.version);
    }
}

const orderIdOf = (m: QueuedMutation) => m.payload.orderId ?? m.payload.targetOrderId;

function drop(m: QueuedMutation, error?: Error) {
    setQueue(queue.filter(q => q.id !== m.id));
    if (!error) return;
    if (awaited.has(m.id)) failures.set(m.id, error);
    else notify(error);
}

async function run() {
    await load();
    // Read the head again each time: changes can be added while one is being sent
    for (let m = queue[0]; m; m = queue[0]) {
        const current = m;
        if (Date.now() - current.timestamp > STALE_TIMEOUT_MS) {
            drop(current, new MutationError('A change made offline was too old to send. Please check the order.'));
            continue;
        }
        try {
            const updated = await send(current);
            drop(current);
            // Later changes to the same order were made on top of this one
            if (updated?.version !== undefined) {
                setQueue(queue.map(q =>
                    orderIdOf(q) === orderIdOf(current) && q.version === current.version
                        ? { ...q, version: updated.version }
                        : q,
                ));
            }
        } catch (e: any) {
            const status = e.response?.status;
            const reason = e.response?.data?.message;
            if (status === 409) {
                drop(current, new Error('STALE_VERSION'));
            } else if (status >= 500 && current.retries + 1 < MAX_SERVER_ERRORS) {
                setQueue(queue.map(q => (q.id === current.id ? { ...q, retries: q.retries + 1 } : q)));
                return;
            } else if (!status || RETRYABLE.includes(status)) {
                return;
            } else {
                drop(current, new MutationError(
                    (Array.isArray(reason) ? reason.join('\n') : reason) || 'The change could not be saved.',
                ));
            }
        }
    }
}

/**
 * Sends everything in the queue. With an `id`, fails when that change did not
 * go through: `STALE_VERSION`, a `MutationError`, or `NOT_SENT` if it is still queued.
 */
export async function drain(id?: string): Promise<void> {
    if (id) awaited.add(id);
    try {
        running ??= run().finally(() => { running = null; });
        await running;
        if (!id) return;
        const failure = failures.get(id);
        if (failure) throw failure;
        if (queue.some(m => m.id === id)) throw new Error('NOT_SENT');
    } finally {
        if (id) {
            awaited.delete(id);
            failures.delete(id);
        }
    }
}
