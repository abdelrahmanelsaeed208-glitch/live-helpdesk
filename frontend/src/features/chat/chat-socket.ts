import { io } from 'socket.io-client';

export function createChatSocket() {
  return io(`${window.location.origin}/chat`, {
    autoConnect: false,
    withCredentials: true,
    transports: ['websocket'],
  });
}
