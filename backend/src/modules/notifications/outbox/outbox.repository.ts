import { Injectable } from '@nestjs/common';
import { OutboxEvent } from '@prisma/client';
import { PrismaService } from '../../../database/prisma.service';

@Injectable()
export class OutboxRepository {
  constructor(private readonly prisma: PrismaService) {}

  claimBatch(batchSize: number, lockTimeoutMs: number): Promise<OutboxEvent[]> {
    const now = new Date();
    const staleLockBefore = new Date(now.getTime() - lockTimeoutMs);
    return this.prisma.$transaction(async (transaction) => {
      // SKIP LOCKED lets multiple publishers claim separate batches without blocking each other.
      const events = await transaction.$queryRaw<OutboxEvent[]>`
        SELECT *
        FROM "OutboxEvent"
        WHERE "publishedAt" IS NULL
          AND "nextAttemptAt" <= ${now}
          AND ("lockedAt" IS NULL OR "lockedAt" < ${staleLockBefore})
        ORDER BY "createdAt" ASC, "id" ASC
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED
      `;
      if (events.length === 0) return events;
      await transaction.outboxEvent.updateMany({
        where: { id: { in: events.map((event) => event.id) } },
        data: { lockedAt: now },
      });
      return events.map((event) => ({ ...event, lockedAt: now }));
    });
  }

  async markPublished(id: string): Promise<boolean> {
    const result = await this.prisma.outboxEvent.updateMany({
      where: { id, publishedAt: null },
      data: { publishedAt: new Date(), lockedAt: null, lastError: null },
    });
    return result.count === 1;
  }

  async markFailed(id: string, retryCount: number, error: string): Promise<void> {
    const backoffMs = Math.min(1000 * 2 ** Math.max(0, retryCount - 1), 300_000);
    await this.prisma.outboxEvent.updateMany({
      where: { id, publishedAt: null },
      data: {
        retryCount,
        nextAttemptAt: new Date(Date.now() + backoffMs),
        lockedAt: null,
        lastError: error.slice(0, 1000),
      },
    });
  }
}
