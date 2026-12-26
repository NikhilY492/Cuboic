import { useEffect, useRef } from 'react';
import { io, Socket } from 'socket.io-client';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL ?? 'http://localhost:3000';

export function useSocket(
    restaurantId: string | null,
    outletId?: string | null,
) {
    const socketRef = useRef<Socket | null>(null);

    useEffect(() => {
        if (!restaurantId) return;

        const socket = io(SOCKET_URL);
        socketRef.current = socket;

        socket.on('connect', () => {
            socket.emit('join', {
                restaurantId,
                ...(outletId ? { outletId } : {}),
            });
        });

        return () => {
            socket.disconnect();
            socketRef.current = null;
        };
    }, [restaurantId, outletId]);

    return socketRef;
}
