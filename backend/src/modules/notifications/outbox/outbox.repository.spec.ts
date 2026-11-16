import { Test } from '@nestjs/testing';
import { PrismaService } from '../../../database/prisma.service';
import { OutboxRepository } from './outbox.repository';

describe('OutboxRepository', () => {
  const event = {
    id: 'event-id',
    aggregateType: 'Ticket',
    aggregateId: 'ticket-id',
    eventType: 'TICKET_STATUS_CHANGED',
    payload: { eventId: 'event-id' },
    createdAt: new Date('2026-11-01T10:00:00.000Z'),
    publishedAt: null,
    retryCount: 0,
    nextAttemptAt: new Date('2026-11-01T10:00:00.000Z'),
    lockedAt: null,
    lastError: null,
  };
  let repository: OutboxRepository;
  let transaction: { $queryRaw: jest.Mock; outboxEvent: { updateMany: jest.Mock } };
  let prisma: { $transaction: jest.Mock; outboxEvent: { updateMany: jest.Mock } };

  beforeEach(async () => {
    transaction = {
      $queryRaw: jest.fn().mockResolvedValue([event]),
      outboxEvent: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    prisma = {
      $transaction: jest.fn((callback: (tx: typeof transaction) => Promise<unknown>) =>
        callback(transaction),
      ),
      outboxEvent: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const moduleRef = await Test.createTestingModule({
      providers: [OutboxRepository, { provide: PrismaService, useValue: prisma }],
    }).compile();
    repository = moduleRef.get(OutboxRepository);
  });

  it('claims pending outbox rows under SKIP LOCKED and records their lock time atomically', async () => {
    const claimed = await repository.claimBatch(10, 60_000);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(transaction.$queryRaw).toHaveBeenCalled();
    expect(transaction.$queryRaw.mock.calls[0][0].join(' ')).toContain('FOR UPDATE SKIP LOCKED');
    expect(transaction.outboxEvent.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: [event.id] } },
        data: { lockedAt: expect.any(Date) },
      }),
    );
    expect(claimed).toHaveLength(1);
    expect(claimed[0].lockedAt).toBeInstanceOf(Date);
  });

  it('marks confirmed events as published and schedules exponential retries on failure', async () => {
    await expect(repository.markPublished(event.id)).resolves.toBe(true);
    expect(prisma.outboxEvent.updateMany).toHaveBeenCalledWith({
      where: { id: event.id, publishedAt: null },
      data: { publishedAt: expect.any(Date), lockedAt: null, lastError: null },
    });

    await repository.markFailed(event.id, 2, 'broker unavailable');
    expect(prisma.outboxEvent.updateMany).toHaveBeenLastCalledWith({
      where: { id: event.id, publishedAt: null },
      data: {
        retryCount: 2,
        nextAttemptAt: expect.any(Date),
        lockedAt: null,
        lastError: 'broker unavailable',
      },
    });
  });
});
