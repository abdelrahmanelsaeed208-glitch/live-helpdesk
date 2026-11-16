import { Test } from '@nestjs/testing';
import { TicketPriority, TicketStatus } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { TicketsRepository } from './tickets.repository';

describe('TicketsRepository', () => {
  const ticket = {
    id: 'ticket-id',
    title: 'Unable to access my account',
    description: 'I cannot sign in to my account after resetting my password.',
    status: TicketStatus.OPEN,
    priority: TicketPriority.MEDIUM,
    customerId: 'customer-id',
    assignedAgentId: null,
    createdAt: new Date('2026-11-01T10:00:00.000Z'),
    updatedAt: new Date('2026-11-01T10:00:00.000Z'),
    resolvedAt: null,
  };
  let repository: TicketsRepository;
  let transaction: {
    user: { findFirst: jest.Mock };
    ticket: {
      create: jest.Mock;
      count: jest.Mock;
      findMany: jest.Mock;
      updateMany: jest.Mock;
      findUniqueOrThrow: jest.Mock;
    };
    ticketAssignment: { create: jest.Mock };
    ticketStatusHistory: { create: jest.Mock };
    outboxEvent: { create: jest.Mock };
  };
  let prisma: { $transaction: jest.Mock };

  beforeEach(async () => {
    transaction = {
      user: { findFirst: jest.fn().mockResolvedValue({ id: 'customer-id' }) },
      ticket: {
        create: jest.fn().mockResolvedValue(ticket),
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([ticket]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue(ticket),
      },
      ticketAssignment: { create: jest.fn().mockResolvedValue({}) },
      ticketStatusHistory: { create: jest.fn().mockResolvedValue({}) },
      outboxEvent: { create: jest.fn().mockResolvedValue({}) },
    };
    prisma = {
      $transaction: jest.fn((callback: (tx: typeof transaction) => Promise<unknown>) =>
        callback(transaction),
      ),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        TicketsRepository,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();
    repository = moduleRef.get(TicketsRepository);
  });

  it('counts and fetches one page from the same repeatable-read snapshot', async () => {
    const result = await repository.findMany({ status: TicketStatus.OPEN }, 2, 10);

    expect(prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: 'RepeatableRead' },
    );
    expect(transaction.ticket.count).toHaveBeenCalledWith({
      where: { status: TicketStatus.OPEN },
    });
    expect(transaction.ticket.findMany).toHaveBeenCalledWith({
      where: { status: TicketStatus.OPEN },
      skip: 10,
      take: 10,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    expect(result).toEqual({ total: 1, items: [ticket] });
  });

  it('creates a ticket and its outbox event within one database transaction', async () => {
    await repository.createTicket({
      customerId: 'customer-id',
      title: ticket.title,
      description: ticket.description,
      affectedDevice: null,
      businessImpact: null,
      stepsTried: null,
      priority: TicketPriority.MEDIUM,
    });

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(transaction.ticket.create).toHaveBeenCalled();
    const outboxData = transaction.outboxEvent.create.mock.calls[0][0].data;
    expect(outboxData.eventType).toBe('TICKET_CREATED');
    expect(outboxData.id).toBe(outboxData.payload.eventId);
  });

  it('does not create tickets for inactive or non-customer accounts', async () => {
    transaction.user.findFirst.mockResolvedValue(null);

    await expect(repository.createTicket({
      customerId: 'disabled-user-id',
      title: ticket.title,
      description: ticket.description,
      affectedDevice: null,
      businessImpact: null,
      stepsTried: null,
      priority: TicketPriority.MEDIUM,
    })).resolves.toBeNull();
    expect(transaction.ticket.create).not.toHaveBeenCalled();
    expect(transaction.outboxEvent.create).not.toHaveBeenCalled();
  });

  it('commits status history and outbox event together with the status change', async () => {
    await repository.changeStatus({
      ticketId: ticket.id,
      oldStatus: TicketStatus.OPEN,
      newStatus: TicketStatus.IN_PROGRESS,
      changedById: 'agent-id',
      customerId: 'customer-id',
      resolvedAt: null,
    });

    expect(transaction.ticket.updateMany).toHaveBeenCalled();
    expect(transaction.ticketStatusHistory.create).toHaveBeenCalled();
    expect(transaction.outboxEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ eventType: 'TICKET_STATUS_CHANGED' }),
      }),
    );
  });

  it('does not write history or events when a concurrent status update wins', async () => {
    transaction.ticket.updateMany.mockResolvedValue({ count: 0 });

    const updated = await repository.changeStatus({
      ticketId: ticket.id,
      oldStatus: TicketStatus.OPEN,
      newStatus: TicketStatus.IN_PROGRESS,
      changedById: 'agent-id',
      customerId: 'customer-id',
      resolvedAt: null,
    });

    expect(updated).toBeNull();
    expect(transaction.ticketStatusHistory.create).not.toHaveBeenCalled();
    expect(transaction.outboxEvent.create).not.toHaveBeenCalled();
  });
});
