import { Test } from '@nestjs/testing';
import { NotFoundException, BadRequestException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { ChatRepository } from './chat.repository';
import { ChatHistoryQueryDto } from './dto/chat.dto';
import { ChatService } from './chat.service';

describe('ChatService', () => {
  const ticket = {
    id: 'ticket-id',
    customerId: 'customer-id',
    assignedAgentId: 'agent-id',
  };
  const message = {
    id: 'message-id',
    ticketId: ticket.id,
    senderId: 'customer-id',
    message: 'Help, please',
    createdAt: new Date('2026-11-01T10:00:00.000Z'),
    sender: { id: 'customer-id', name: 'Customer' },
  };
  let service: ChatService;
  let repository: {
    findActiveUser: jest.Mock;
    findTicket: jest.Mock;
    createMessage: jest.Mock;
    findMessages: jest.Mock;
  };

  beforeEach(async () => {
    repository = {
      findActiveUser: jest.fn().mockResolvedValue({ id: 'customer-id', role: UserRole.CUSTOMER }),
      findTicket: jest.fn().mockResolvedValue(ticket),
      createMessage: jest.fn().mockResolvedValue(message),
      findMessages: jest.fn().mockResolvedValue([message]),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [ChatService, { provide: ChatRepository, useValue: repository }],
    }).compile();
    service = moduleRef.get(ChatService);
  });

  it('allows only the customer, currently assigned agent, and admins to access chat', async () => {
    await expect(service.canAccessTicket(ticket.id, 'customer-id')).resolves.toBe(true);

    repository.findActiveUser.mockResolvedValue({ id: 'agent-id', role: UserRole.AGENT });
    await expect(service.canAccessTicket(ticket.id, 'agent-id')).resolves.toBe(true);

    repository.findActiveUser.mockResolvedValue({ id: 'admin-id', role: UserRole.ADMIN });
    await expect(service.canAccessTicket(ticket.id, 'admin-id')).resolves.toBe(true);

    repository.findActiveUser.mockResolvedValue({ id: 'other-id', role: UserRole.CUSTOMER });
    await expect(service.canAccessTicket(ticket.id, 'other-id')).resolves.toBe(false);
    await expect(service.getMessages(ticket.id, new ChatHistoryQueryDto(), 'other-id')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('persists normalized messages only for users who can access the ticket', async () => {
    await service.createMessage(ticket.id, '  Help, please  ', 'customer-id');
    expect(repository.createMessage).toHaveBeenCalledWith({
      ticketId: ticket.id,
      senderId: 'customer-id',
      message: 'Help, please',
    });

    await expect(service.createMessage(ticket.id, '   ', 'customer-id')).rejects.toThrow(
      BadRequestException,
    );
    repository.findActiveUser.mockResolvedValue(null);
    await expect(service.createMessage(ticket.id, 'Unauthorized', 'inactive-id')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('returns newest history page in chronological display order', async () => {
    const older = { ...message, id: 'older-message', createdAt: new Date('2026-11-01T09:00:00.000Z') };
    repository.findMessages.mockResolvedValue([message, older]);
    const query = Object.assign(new ChatHistoryQueryDto(), { page: 1, limit: 1 });

    await expect(service.getMessages(ticket.id, query, 'customer-id')).resolves.toEqual({
      items: [message],
      page: 1,
      limit: 1,
      hasMore: true,
    });
    expect(repository.findMessages).toHaveBeenCalledWith(ticket.id, 1, 2);
  });
});
