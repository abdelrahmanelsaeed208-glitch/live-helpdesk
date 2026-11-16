import { useEffect, useRef, useState } from 'react';
import { apiErrorMessage } from '../../lib/api-error';
import {
  notificationsApi,
  type HelpdeskNotification,
  type NotificationList,
} from './notifications-api';

type NotificationBellProps = {
  userId: string;
  onSelectTicket: (ticketId: string) => void;
};

const emptyNotifications: NotificationList = {
  items: [],
  page: 1,
  limit: 30,
  total: 0,
  totalPages: 0,
  hasMore: false,
  unreadCount: 0,
};

export function NotificationBell({ userId, onSelectTicket }: NotificationBellProps) {
  const [notifications, setNotifications] = useState(emptyNotifications);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const refreshRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    let active = true;
    let refreshing = false;
    async function refresh() {
      if (refreshing) return;
      refreshing = true;
      try {
        const result = await notificationsApi.list();
        if (active) {
          setNotifications(result);
          setError(null);
        }
      } catch (requestError) {
        if (active) setError(apiErrorMessage(requestError, 'Could not load notifications.'));
      } finally {
        if (active) setLoading(false);
        refreshing = false;
      }
    }
    refreshRef.current = () => void refresh();

    function refreshWhenVisible() {
      if (document.visibilityState === 'visible') void refresh();
    }

    setNotifications(emptyNotifications);
    setLoading(true);
    void refresh();
    const timer = window.setInterval(() => void refresh(), 10_000);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [userId]);

  async function markRead(notification: HelpdeskNotification) {
    if (notification.readAt) return;
    try {
      const updated = await notificationsApi.markRead(notification.id);
      setNotifications((current) => ({
        ...current,
        items: current.items.map((item) => (item.id === updated.id ? updated : item)),
        unreadCount: Math.max(0, current.unreadCount - 1),
      }));
      setError(null);
    } catch (requestError) {
      setError(apiErrorMessage(requestError, 'Could not update this notification.'));
    }
  }

  async function markAllRead() {
    try {
      await notificationsApi.markAllRead();
      setNotifications((current) => ({
        ...current,
        items: current.items.map((item) => ({ ...item, readAt: item.readAt ?? new Date().toISOString() })),
        unreadCount: 0,
      }));
      setError(null);
    } catch (requestError) {
      setError(apiErrorMessage(requestError, 'Could not update your notifications.'));
    }
  }

  async function openNotification(notification: HelpdeskNotification) {
    await markRead(notification);
    const ticketId = notification.data.ticketId;
    if (typeof ticketId === 'string') {
      onSelectTicket(ticketId);
      setIsOpen(false);
    }
  }

  return (
    <div className="notification-wrap">
      <button
        className="notification-toggle"
        type="button"
        aria-label={`Notifications${notifications.unreadCount ? `, ${notifications.unreadCount} unread` : ''}`}
        aria-expanded={isOpen}
        onClick={() => {
          setIsOpen(!isOpen);
          if (!isOpen) refreshRef.current();
        }}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
        </svg>
        {notifications.unreadCount > 0 && <span className="notification-count">{notifications.unreadCount}</span>}
      </button>
      {isOpen && (
        <section className="notification-popover" aria-label="Notifications">
          <header className="notification-header">
            <div><h2>Notifications</h2><span>{notifications.unreadCount} unread</span></div>
            {notifications.unreadCount > 0 && (
              <button className="text-button" type="button" onClick={markAllRead}>Mark all read</button>
            )}
          </header>
          {error && <p className="inline-error" role="alert">{error}</p>}
          {loading && <p className="muted-message">Loading notifications…</p>}
          {!loading && notifications.items.length === 0 && <p className="muted-message">You’re all caught up.</p>}
          <div className="notification-list">
            {notifications.items.map((notification) => (
              <button
                className={`notification-item ${notification.readAt ? '' : 'notification-unread'}`}
                key={notification.id}
                type="button"
                onClick={() => void openNotification(notification)}
              >
                <span className="notification-item-dot" />
                <span className="notification-item-copy">
                  <strong>{notification.title}</strong>
                  <span>{notification.body}</span>
                  <time dateTime={notification.createdAt}>
                    {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
                      new Date(notification.createdAt),
                    )}
                  </time>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
