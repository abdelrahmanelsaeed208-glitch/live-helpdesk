import { Test } from '@nestjs/testing';
import { PrismaService } from '../../database/prisma.service';
import { ChatRepository } from './chat.repository';

describe('ChatRepository', () => {
  const message = {
    id: 'message-id',
    ticketId: 'ticket-id',
    senderId: 'customer-id',
    message: 'Help, please',
    createdAt: new Date('2026-11-01T10:00:00.000Z'),
    sender: { id: 'customer-id', name: 'Customer' },
  };
  let repository: ChatRepository;
  let transaction: {
    chatMessage: { create: jest.Mock };
    outboxEvent: { create: jest.Mock };
  };
  let prisma: { $transaction: jest.Mock; chatMessage: { findMany: jest.Mock } };

  beforeEach(async () => {
    transaction = {
      chatMessage: { create: jest.fn().mockResolvedValue(message) },
      outboxEvent: { create: jest.fn().mockResolvedValue({}) },
    };
    prisma = {
      $transaction: jest.fn((callback: (tx: typeof transaction) => Promise<unknown>) =>
        callback(transaction),
      ),
      chatMessage: { findMany: jest.fn().mockResolvedValue([message]) },
    };
    const moduleRef = await Test.createTestingModule({
      providers: [ChatRepository, { provide: PrismaService, useValue: prisma }],
    }).compile();
    repository = moduleRef.get(ChatRepository);
  });

  it('stores the chat message and outbox event in one transaction', async () => {
    await repository.createMessage({
      ticketId: message.ticketId,
      senderId: message.senderId,
      message: message.message,
    });

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(transaction.chatMessage.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          ticketId: message.ticketId,
          senderId: message.senderId,
          message: message.message,
        }),
        include: { sender: { select: { id: true, name: true } } },
      }),
    );
    const event = transaction.outboxEvent.create.mock.calls[0][0].data;
    expect(event.eventType).toBe('CHAT_MESSAGE_CREATED');
    expect(event.id).toBe(event.payload.eventId);
  });

  it('queries message history in reverse chronological order using the requested page', async () => {
    await repository.findMessages('ticket-id', 3, 10);

    expect(prisma.chatMessage.findMany).toHaveBeenCalledWith({
      where: { ticketId: 'ticket-id' },
      include: { sender: { select: { id: true, name: true } } },
      skip: 20,
      take: 10,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  });
});
