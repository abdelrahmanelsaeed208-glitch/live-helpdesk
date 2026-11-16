import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { NotificationListQueryDto } from './dto/notification.dto';
import { NotificationsRepository } from './notifications.repository';

export interface OutboxEnvelope {
  id: string;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  payload: Prisma.JsonValue;
}

export class InvalidOutboxMessageError extends Error {}

@Injectable()
export class NotificationsService {
  constructor(private readonly notifications: NotificationsRepository) {}

  async list(query: NotificationListQueryDto, userId: string) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const { items, total, unreadCount } = await this.notifications.listForUser(userId, page, limit);
    return {
      items,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      hasMore: page * limit < total,
      unreadCount,
    };
  }

  async markRead(id: string, userId: string) {
    const notification = await this.notifications.markRead(id, userId);
    if (!notification) throw new NotFoundException('Notification not found.');
    return notification;
  }

  async markAllRead(userId: string) {
    const result = await this.notifications.markAllRead(userId);
    return { updated: result.count };
  }

  async processOutboxEvent(event: OutboxEnvelope): Promise<void> {
    switch (event.eventType) {
      case 'TICKET_CREATED':
        await this.handleTicketCreated(event);
        return;
      case 'TICKET_ASSIGNED':
      case 'TICKET_REASSIGNED':
        await this.handleAssignment(event);
        return;
      case 'TICKET_STATUS_CHANGED':
        await this.handleStatusChanged(event);
        return;
      case 'CHAT_MESSAGE_CREATED':
        await this.handleChatMessage(event);
        return;
      default:
        return;
    }
  }

  private async handleTicketCreated(event: OutboxEnvelope): Promise<void> {
    const customerId = this.requiredString(event.payload, 'customerId');
    const ticketId = event.aggregateId;
    const admins = await this.notifications.findActiveAdminIds();
    await this.createNotifications(
      event,
      admins.map((admin) => admin.id),
      'TICKET_CREATED',
      'New support ticket',
      'A customer created a support ticket.',
      { ticketId, customerId },
    );
  }

  private async handleAssignment(event: OutboxEnvelope): Promise<void> {
    const customerId = this.requiredString(event.payload, 'customerId');
    const assignedAgentId = this.requiredString(event.payload, 'assignedAgentId');
    const isReassignment = event.eventType === 'TICKET_REASSIGNED';
    await this.createNotifications(
      event,
      [customerId, assignedAgentId],
      event.eventType,
      isReassignment ? 'Ticket reassigned' : 'Ticket assigned',
      isReassignment
        ? 'A support ticket assignment has changed.'
        : 'A support ticket has been assigned to you.',
      { ticketId: event.aggregateId, assignedAgentId },
    );
  }

  private async handleStatusChanged(event: OutboxEnvelope): Promise<void> {
    const customerId = this.requiredString(event.payload, 'customerId');
    const status = this.requiredString(event.payload, 'newStatus');
    await this.createNotifications(
      event,
      [customerId],
      'TICKET_STATUS_CHANGED',
      'Ticket status updated',
      `Your support ticket is now ${status.toLowerCase().replaceAll('_', ' ')}.`,
      { ticketId: event.aggregateId, status },
    );
  }

  private async handleChatMessage(event: OutboxEnvelope): Promise<void> {
    const senderId = this.requiredString(event.payload, 'senderId');
    const ticketId = this.requiredString(event.payload, 'ticketId');
    const ticket = await this.notifications.findTicketRecipients(ticketId);
    if (!ticket) return;
    const recipientIds = [ticket.customerId, ticket.assignedAgentId].filter(
      (id): id is string => Boolean(id) && id !== senderId,
    );
    await this.createNotifications(
      event,
      recipientIds,
      'CHAT_MESSAGE_RECEIVED',
      'New ticket message',
      'A new message was added to your support ticket.',
      { ticketId },
    );
  }

  private async createNotifications(
    event: OutboxEnvelope,
    recipientIds: string[],
    type: string,
    title: string,
    body: string,
    data: Prisma.InputJsonObject,
  ): Promise<void> {
    const uniqueIds = [...new Set(recipientIds)];
    const activeIds = await this.notifications.findActiveUserIds(uniqueIds);
    if (activeIds.length === 0) return;
    await this.notifications.createForUsers(
      activeIds.map((userId) => ({
        userId,
        eventId: event.id,
        type,
        title,
        body,
        data,
      })),
    );
  }

  private requiredString(payload: Prisma.JsonValue, key: string): string {
    if (payload === null || Array.isArray(payload) || typeof payload !== 'object') {
      throw new InvalidOutboxMessageError('Outbox event payload must be an object.');
    }
    const value = payload[key];
    if (typeof value !== 'string' || value.length === 0) {
      throw new InvalidOutboxMessageError(`Outbox event payload is missing ${key}.`);
    }
    return value;
  }
}
