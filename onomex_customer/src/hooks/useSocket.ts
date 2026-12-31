import { useEffect, useRef } from 'react';
import { io, Socket } from 'socket.io-client';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL ?? 'http://localhost:3000';

/** Guests may only follow a single order; restaurant rooms are staff-only. */
export function useSocket(orderId: string | null) {
    const socketRef = useRef<Socket | null>(null);

    useEffect(() => {
        if (!orderId) return;

        const socket = io(SOCKET_URL);
        socketRef.current = socket;

        socket.on('connect', () => {
            socket.emit('join', { orderId });
        });

        return () => {
            socket.disconnect();
            socketRef.current = null;
        };
    }, [orderId]);

    return socketRef;
}
