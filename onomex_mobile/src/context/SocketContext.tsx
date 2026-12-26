import React, { createContext, useContext, useState, useEffect, useRef, type ReactNode } from 'react';
import { io, type Socket } from 'socket.io-client';
import * as SecureStore from 'expo-secure-store';
import { BASE_URL } from '../api/client';

type EventMap = Record<string, (...args: any[]) => void>;

const SocketContext = createContext<Socket | null>(null);

interface SocketProviderProps {
    restaurantId: string | null | undefined;
    outletId?: string | null;
    children: ReactNode;
}

export function SocketProvider({ restaurantId, outletId, children }: SocketProviderProps) {
    const [socket, setSocket] = useState<Socket | null>(null);

    useEffect(() => {
        if (!restaurantId) return;

        let active = true;
        let currentSocket: Socket | null = null;

        SecureStore.getItemAsync('access_token').then(token => {
            if (!active) return;

            const s = io(BASE_URL, {
                transports: ['websocket', 'polling'],
                auth: token ? { token, outletId: outletId ?? undefined } : undefined,
            });
            currentSocket = s;

            s.on('connect', () => {
                if (__DEV__) console.log(`[Socket] Connected: ${s.id} → room: ${restaurantId}`);
                s.emit('join', {
                    restaurantId,
                    ...(outletId ? { outletId } : {}),
                });
            });

            s.on('disconnect', (reason) => {
                if (__DEV__) console.log(`[Socket] Disconnected: ${reason}`);
            });

            s.on('connect_error', (error) => {
                if (__DEV__) console.error('[Socket] Connection error:', error);
            });

            setSocket(s);
        });

        return () => {
            active = false;
            currentSocket?.disconnect();
            setSocket(null);
        };
    }, [restaurantId, outletId]);

    return (
        <SocketContext.Provider value={socket}>
            {children}
        </SocketContext.Provider>
    );
}

export function useSocketEvent(
    restaurantId: string | null | undefined,
    events: EventMap
) {
    const socket = useContext(SocketContext);
    const eventsRef = useRef(events);
    eventsRef.current = events;

    useEffect(() => {
        if (!socket || !restaurantId) return;

        const stableHandlers: Record<string, (...args: any[]) => void> = {};
        Object.keys(eventsRef.current).forEach(event => {
            stableHandlers[event] = (...args: any[]) => eventsRef.current[event]?.(...args);
            const fullEvent = `${event}:${restaurantId}`;
            if (__DEV__) console.log(`[Socket] Registering: ${fullEvent}`);
            socket.on(fullEvent, stableHandlers[event]);
        });

        return () => {
            Object.keys(stableHandlers).forEach(event => {
                socket.off(`${event}:${restaurantId}`, stableHandlers[event]);
            });
        };
    }, [socket, restaurantId]);
}
