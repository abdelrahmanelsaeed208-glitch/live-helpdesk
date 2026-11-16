import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { OutboxEvent } from '@prisma/client';
import { ConfirmChannel } from 'amqplib';
import { EVENTS_EXCHANGE } from '../rabbitmq/rabbitmq.constants';
import { RabbitMqService } from '../rabbitmq/rabbitmq.service';
import { assertRabbitMqTopology } from '../rabbitmq/rabbitmq.topology';
import { OutboxRepository } from './outbox.repository';

const POLL_INTERVAL_MS = 1000;
const BATCH_SIZE = 25;
const LOCK_TIMEOUT_MS = 60_000;

@Injectable()
export class OutboxPublisherService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxPublisherService.name);
  private channel: ConfirmChannel | null = null;
  private channelPromise: Promise<ConfirmChannel> | null = null;
  private timer: NodeJS.Timeout | null = null;
  private publishing = false;
  private lastCycleErrorAt = 0;

  constructor(
    private readonly rabbitMq: RabbitMqService,
    private readonly outbox: OutboxRepository,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.publishBatch(), POLL_INTERVAL_MS);
    void this.publishBatch();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async publishBatch(): Promise<void> {
    if (this.publishing) return;
    this.publishing = true;
    try {
      const channel = await this.getChannel();
      const events = await this.outbox.claimBatch(BATCH_SIZE, LOCK_TIMEOUT_MS);
      for (const event of events) await this.publishOne(channel, event);
      this.lastCycleErrorAt = 0;
    } catch (error) {
      const now = Date.now();
      if (now - this.lastCycleErrorAt >= 30_000) {
        this.logger.error(`Outbox publisher cycle failed: ${this.errorMessage(error)}`);
        this.lastCycleErrorAt = now;
      }
    } finally {
      this.publishing = false;
    }
  }

  private async publishOne(channel: ConfirmChannel, event: OutboxEvent): Promise<void> {
    try {
      // Wait for the broker's confirm before marking the event published in PostgreSQL.
      await new Promise<void>((resolve, reject) => {
        channel.publish(
          EVENTS_EXCHANGE,
          event.eventType,
          Buffer.from(JSON.stringify(event)),
          {
            persistent: true,
            contentType: 'application/json',
            messageId: event.id,
            type: event.eventType,
            timestamp: Math.floor(event.createdAt.getTime() / 1000),
          },
          (error) => (error ? reject(error) : resolve()),
        );
      });
      const marked = await this.outbox.markPublished(event.id);
      if (!marked) this.logger.warn(`Outbox event ${event.id} was published but not marked as complete.`);
    } catch (error) {
      const retryCount = event.retryCount + 1;
      await this.outbox.markFailed(event.id, retryCount, this.errorMessage(error));
      this.logger.error(`Outbox event ${event.id} publish failed; retry ${retryCount} scheduled.`);
    }
  }

  private async getChannel(): Promise<ConfirmChannel> {
    if (this.channel) return this.channel;
    if (this.channelPromise) return this.channelPromise;

    this.channelPromise = this.rabbitMq
      .createConfirmChannel()
      .then(async (channel) => {
        channel.on('error', (error: Error) => this.logger.error(`RabbitMQ publisher channel error: ${error.message}`));
        channel.on('close', () => {
          if (this.channel === channel) this.channel = null;
        });
        try {
          await assertRabbitMqTopology(channel);
        } catch (error) {
          try {
            await channel.close();
          } catch (closeError) {
            this.logger.error(`Could not close the incomplete publisher channel: ${this.errorMessage(closeError)}`);
          }
          throw error;
        }
        this.channel = channel;
        return channel;
      })
      .finally(() => {
        this.channelPromise = null;
      });

    return this.channelPromise;
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'Unknown RabbitMQ or database error.';
  }
}
