import { useState, useEffect, useCallback, useSyncExternalStore } from 'react';
import { Alert } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import * as store from './mutationStore';

export type { MutationType, QueuedMutation } from './mutationStore';

const RETRY_MS = 30_000;

/** Tells the user why a change was not saved. A change that is still queued is not a failure. */
export function alertMutationFailure(error: any, onDismiss?: () => void) {
    const buttons = [{ text: 'OK', onPress: onDismiss }];
    if (error?.message === 'STALE_VERSION') {
        Alert.alert(
            'Order Updated',
            'This order was modified by someone else. Your changes could not be applied.',
            buttons,
        );
    } else if (error?.rejected) {
        Alert.alert('Change Not Saved', error.message, buttons);
    }
}

store.onUnattendedFailure(error => alertMutationFailure(error));

export function useMutationQueue() {
    const queue = useSyncExternalStore(store.subscribe, store.getQueue);
    const [isOnline, setIsOnline] = useState(true);
    const hasQueued = queue.length > 0;

    useEffect(() => {
        store.load();
        return NetInfo.addEventListener((state: any) => {
            setIsOnline(!!state.isConnected);
        });
    }, []);

    // Send what is waiting on start and when the connection returns, then keep trying
    useEffect(() => {
        if (!isOnline || !hasQueued) return;
        store.drain();
        const retry = setInterval(() => store.drain(), RETRY_MS);
        return () => clearInterval(retry);
    }, [isOnline, hasQueued]);

    const drain = useCallback(
        async (id?: string) => {
            if (isOnline) await store.drain(id);
        },
        [isOnline],
    );

    return { queue, enqueue: store.enqueue, drain, isOnline };
}
