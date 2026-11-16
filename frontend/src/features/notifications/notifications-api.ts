import { api } from '../../lib/api';

export interface HelpdeskNotification {
  id: string;
  eventId: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  createdAt: string;
  readAt: string | null;
}

export interface NotificationList {
  items: HelpdeskNotification[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
  unreadCount: number;
}

export const notificationsApi = {
  async list(): Promise<NotificationList> {
    const response = await api.get<NotificationList>('/notifications', {
      params: { page: 1, limit: 30 },
    });
    return response.data;
  },
  async markRead(id: string): Promise<HelpdeskNotification> {
    const response = await api.patch<HelpdeskNotification>(`/notifications/${id}/read`);
    return response.data;
  },
  async markAllRead(): Promise<{ updated: number }> {
    const response = await api.patch<{ updated: number }>('/notifications/read-all');
    return response.data;
  },
};
