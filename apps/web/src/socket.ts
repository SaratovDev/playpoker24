import { io, type Socket } from 'socket.io-client';

/**
 * Один сокет на вкладку. Авторизация — по cookie, как у HTTP:
 * отдельного токена нет, поэтому `withCredentials` обязателен.
 */
let socket: Socket | undefined;

export function getSocket(): Socket {
  socket ??= io({
    path: '/socket.io',
    transports: ['websocket'],
    withCredentials: true,
    autoConnect: true,
    // Телефон в лифте: не сдаёмся после первой же попытки.
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 500,
    reconnectionDelayMax: 4000,
  });
  return socket;
}

export function resetSocket(): void {
  socket?.removeAllListeners();
  socket?.disconnect();
  socket = undefined;
}
