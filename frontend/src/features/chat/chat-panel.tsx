import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Socket } from 'socket.io-client';
import { apiErrorMessage } from '../../lib/api-error';
import { chatApi, type ChatMessage, type Ticket } from '../tickets/tickets-api';
import { createChatSocket } from './chat-socket';

type ChatPanelProps = { ticket: Ticket; userId: string };
type ConnectionState = 'connecting' | 'connected' | 'offline' | 'revoked' | 'unavailable';

function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const messages = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) messages.set(message.id, message);
  return [...messages.values()].sort(
    (first, second) =>
      new Date(first.createdAt).getTime() - new Date(second.createdAt).getTime() ||
      first.id.localeCompare(second.id),
  );
}

export function ChatPanel({ ticket, userId }: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [historyPage, setHistoryPage] = useState(1);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [messageText, setMessageText] = useState('');
  const [connection, setConnection] = useState<ConnectionState>('connecting');
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    let active = true;
    setMessages([]);
    setHistoryPage(1);
    setHasOlderMessages(false);
    setConnection('connecting');
    setLoadingHistory(true);
    setError(null);
    async function connectToConversation() {
      try {
        const result = await chatApi.history(ticket.id, 1, 50);
        if (!active) return;
        setMessages((current) => mergeMessages(current, result.items));
        setHasOlderMessages(result.hasMore);
      } catch (requestError) {
        if (active) {
          setError(apiErrorMessage(requestError, 'Could not load this conversation.'));
          setConnection('unavailable');
        }
        return;
      } finally {
        if (active) setLoadingHistory(false);
      }

      if (!active) return;
      const socket = createChatSocket();
      socketRef.current = socket;
      socket.on('connect', () => setConnection('connecting'));
      socket.on('chat:ready', () => socket.emit('ticket:join', { ticketId: ticket.id }));
      socket.on('ticket:joined', () => setConnection('connected'));
      socket.on('chat:message', (message: ChatMessage) => {
        if (message.ticketId === ticket.id) setMessages((current) => mergeMessages(current, [message]));
      });
      socket.on('ticket:access-revoked', (payload: { ticketId: string }) => {
        if (payload.ticketId === ticket.id) setConnection('revoked');
      });
      socket.on('chat:error', () => {
        setError('Your chat session is not authorized. Sign in again.');
        setConnection('revoked');
      });
      socket.on('exception', () => setError('The chat request could not be completed.'));
      socket.on('connect_error', () => setConnection('offline'));
      socket.on('disconnect', () => setConnection((current) => (current === 'revoked' ? current : 'offline')));
      socket.connect();
    }

    void connectToConversation();

    return () => {
      active = false;
      if (socketRef.current?.connected) socketRef.current.emit('ticket:leave', { ticketId: ticket.id });
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, [ticket.id]);

  async function loadOlderMessages() {
    const nextPage = historyPage + 1;
    setLoadingOlder(true);
    setError(null);
    try {
      const result = await chatApi.history(ticket.id, nextPage, 50);
      setMessages((current) => mergeMessages(current, result.items));
      setHistoryPage(nextPage);
      setHasOlderMessages(result.hasMore);
    } catch (requestError) {
      setError(apiErrorMessage(requestError, 'Could not load older messages.'));
    } finally {
      setLoadingOlder(false);
    }
  }

  function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = messageText.trim();
    if (!text || connection !== 'connected' || !socketRef.current?.connected) return;
    setError(null);
    socketRef.current?.emit('chat:send', { ticketId: ticket.id, message: text });
    setMessageText('');
  }

  const connectionLabel = {
    connecting: 'Connecting…',
    connected: 'Live',
    offline: 'Reconnecting…',
    revoked: 'Access changed',
    unavailable: 'Unavailable',
  }[connection];

  return (
    <section className="chat-panel" aria-label={`Conversation for ${ticket.title}`}>
      <header className="chat-heading">
        <div>
          <p className="eyebrow">TICKET CONVERSATION</p>
          <h3>Messages</h3>
        </div>
        <span className={`chat-status chat-status-${connection}`}>
          <span className="live-indicator" />
          {connectionLabel}
        </span>
      </header>
      {error && <p className="inline-error" role="alert">{error}</p>}
      <div className="chat-message-list" aria-live="polite">
        {hasOlderMessages && (
          <button className="text-button chat-older" type="button" disabled={loadingOlder} onClick={loadOlderMessages}>
            {loadingOlder ? 'Loading…' : 'Load older messages'}
          </button>
        )}
        {loadingHistory && <p className="muted-message">Loading conversation…</p>}
        {!loadingHistory && messages.length === 0 && (
          <p className="muted-message">No messages yet. Start a conversation with your support team.</p>
        )}
        {messages.map((message) => {
          const ownMessage = message.senderId === userId;
          return (
            <article className={`chat-message ${ownMessage ? 'chat-message-own' : ''}`} key={message.id}>
              <div className="chat-message-meta">
                <strong>{ownMessage ? 'You' : message.sender.name}</strong>
                <time dateTime={message.createdAt}>
                  {new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(
                    new Date(message.createdAt),
                  )}
                </time>
              </div>
              <p>{message.message}</p>
            </article>
          );
        })}
      </div>
      <form className="chat-composer" onSubmit={sendMessage}>
        <label className="sr-only" htmlFor="chat-message">Write a message</label>
        <textarea
          id="chat-message"
          rows={2}
          maxLength={5000}
          value={messageText}
          onChange={(event) => setMessageText(event.target.value)}
          placeholder={connection === 'connected' ? 'Write a reply…' : 'Waiting for a secure connection…'}
          disabled={connection !== 'connected'}
        />
        <button className="primary-button" type="submit" disabled={!messageText.trim() || connection !== 'connected'}>
          Send
        </button>
      </form>
    </section>
  );
}
