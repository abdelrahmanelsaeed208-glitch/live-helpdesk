import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { NotificationListQueryDto } from './dto/notification.dto';
import { NotificationsRepository } from './notifications.repository';
import { InvalidOutboxMessageError, NotificationsService, OutboxEnvelope } from './notifications.service';

describe('NotificationsService', () => {
  const event: OutboxEnvelope = {
    id: 'event-id',
    aggregateType: 'Ticket',
    aggregateId: 'ticket-id',
    eventType: 'TICKET_ASSIGNED',
    payload: { eventId: 'event-id', customerId: 'customer-id', assignedAgentId: 'agent-id' },
  };
  let service: NotificationsService;
  let repository: {
    listForUser: jest.Mock;
    findActiveAdminIds: jest.Mock;
    findTicketRecipients: jest.Mock;
    findActiveUserIds: jest.Mock;
    createForUsers: jest.Mock;
    markRead: jest.Mock;
    markAllRead: jest.Mock;
  };

  beforeEach(async () => {
    repository = {
      listForUser: jest.fn().mockResolvedValue({ items: [], total: 0, unreadCount: 0 }),
      findActiveAdminIds: jest.fn().mockResolvedValue([{ id: 'admin-id' }]),
      findTicketRecipients: jest.fn().mockResolvedValue({
        customerId: 'customer-id',
        assignedAgentId: 'agent-id',
      }),
      findActiveUserIds: jest.fn((ids: string[]) => Promise.resolve(ids)),
      createForUsers: jest.fn().mockResolvedValue({ count: 1 }),
      markRead: jest.fn().mockResolvedValue({ id: 'notification-id' }),
      markAllRead: jest.fn().mockResolvedValue({ count: 2 }),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [NotificationsService, { provide: NotificationsRepository, useValue: repository }],
    }).compile();
    service = moduleRef.get(NotificationsService);
  });

  it('creates deduplicable notifications for the customer and assigned agent', async () => {
    await service.processOutboxEvent(event);

    expect(repository.createForUsers).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          userId: 'customer-id',
          eventId: event.id,
          type: 'TICKET_ASSIGNED',
          data: { ticketId: event.aggregateId, assignedAgentId: 'agent-id' },
        }),
        expect.objectContaining({ userId: 'agent-id', eventId: event.id }),
      ]),
    );
  });

  it('notifies administrators about new tickets and omits the message sender', async () => {
    await service.processOutboxEvent({
      ...event,
      eventType: 'TICKET_CREATED',
      payload: { eventId: 'event-id', customerId: 'customer-id' },
    });
    expect(repository.createForUsers).toHaveBeenCalledWith([
      expect.objectContaining({ userId: 'admin-id', type: 'TICKET_CREATED' }),
    ]);

    await service.processOutboxEvent({
      ...event,
      eventType: 'CHAT_MESSAGE_CREATED',
      payload: { eventId: 'event-id', ticketId: 'ticket-id', senderId: 'customer-id' },
    });
    expect(repository.findActiveUserIds).toHaveBeenLastCalledWith(['agent-id']);
    expect(repository.createForUsers).toHaveBeenLastCalledWith([
      expect.objectContaining({ userId: 'agent-id', type: 'CHAT_MESSAGE_RECEIVED' }),
    ]);
  });

  it('rejects malformed notification events so the consumer can dead-letter them', async () => {
    await expect(
      service.processOutboxEvent({ ...event, payload: { eventId: 'event-id' } }),
    ).rejects.toThrow(InvalidOutboxMessageError);
  });

  it('returns per-user unread counts and prevents reading another user’s notification', async () => {
    repository.listForUser.mockResolvedValue({ items: [], total: 25, unreadCount: 4 });
    await expect(
      service.list(Object.assign(new NotificationListQueryDto(), { page: 2, limit: 10 }), 'customer-id'),
    ).resolves.toEqual({
      items: [],
      page: 2,
      limit: 10,
      total: 25,
      totalPages: 3,
      hasMore: true,
      unreadCount: 4,
    });

    repository.markRead.mockResolvedValue(null);
    await expect(service.markRead('notification-id', 'another-user')).rejects.toThrow(NotFoundException);
  });
});
