import { useCallback, useState } from 'react';
import { alertMutationFailure, useMutationQueue, type MutationType } from './useMutationQueue';

export function useOptimisticMutation<T>(
    initialState: T,
    onStateUpdate: (newState: T) => void,
    onConflictCallback?: () => void
) {
    const { enqueue, drain, isOnline } = useMutationQueue();
    // Keep track of any in-flight mutations for UI feedback (e.g. opacity: 0.85)
    const [isPending, setIsPending] = useState(false);

    const execute = useCallback(async (
        type: MutationType,
        payload: any,
        version: number | undefined,
        optimisticStateFn: (prev: T) => T
    ) => {
        // 1. Snapshot
        const snapshot = initialState;
        
        // 2. Optimistic UI
        const nextState = optimisticStateFn(snapshot);
        onStateUpdate(nextState);
        setIsPending(true);

        // 3. Enqueue
        const mutation = enqueue(type, payload, version);

        // 4. Try drain immediately if online
        if (isOnline) {
            try {
                await drain(mutation.id);
                setIsPending(false);
            } catch (e: any) {
                onStateUpdate(snapshot); // Rollback; an unsent change stays queued
                setIsPending(false);
                alertMutationFailure(e, onConflictCallback);
            }
        } else {
            // Offline - UI stays optimistic, will drain later
            setIsPending(false);
        }
    }, [initialState, onStateUpdate, enqueue, drain, isOnline, onConflictCallback]);

    return { execute, isPending };
}
