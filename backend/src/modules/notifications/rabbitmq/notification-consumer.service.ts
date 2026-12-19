import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ConfirmChannel, ConsumeMessage } from 'amqplib';
import {
  MAX_DELIVERY_RETRIES,
  NOTIFICATIONS_QUEUE,
  RETRY_QUEUE,
} from './rabbitmq.constants';
import { RabbitMqService } from './rabbitmq.service';
import { assertRabbitMqTopology } from './rabbitmq.topology';
import {
  InvalidOutboxMessageError,
  NotificationsService,
  OutboxEnvelope,
} from '../notifications.service';

const RECONNECT_INTERVAL_MS = 3000;
const MAX_RETRY_HEADER = 'x-retry-count';

@Injectable()
export class NotificationConsumerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationConsumerService.name);
  private channel: ConfirmChannel | null = null;
  private channelPromise: Promise<ConfirmChannel | null> | null = null;
  private timer: NodeJS.Timeout | null = null;
  private lastConnectionWarning = 0;
  private consumerTag: string | null = null;

  constructor(
    private readonly rabbitMq: RabbitMqService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.ensureConsumer(), RECONNECT_INTERVAL_MS);
    void this.ensureConsumer();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    const channel = this.channel;
    this.channel = null;
    if (!channel) return;
    try {
      if (this.consumerTag) await channel.cancel(this.consumerTag);
      await channel.close();
    } catch (error) {
      this.logger.warn(`Notification consumer shutdown completed with a channel warning: ${this.errorMessage(error)}`);
    } finally {
      this.consumerTag = null;
    }
  }

  private async ensureConsumer(): Promise<void> {
    if (this.channel || this.channelPromise) return;
    this.channelPromise = this.createConsumerChannel()
      .then((channel) => {
        this.channel = channel;
        this.lastConnectionWarning = 0;
        this.logger.log('RabbitMQ notification consumer is connected.');
        return channel;
      })
      .catch((error: unknown) => {
        const now = Date.now();
        if (now - this.lastConnectionWarning >= 30_000) {
          this.logger.error(`RabbitMQ notification consumer unavailable: ${this.errorMessage(error)}`);
          this.lastConnectionWarning = now;
        }
        return null;
      })
      .finally(() => {
        this.channelPromise = null;
      });

    await this.channelPromise;
  }

  private async createConsumerChannel(): Promise<ConfirmChannel> {
    const channel = await this.rabbitMq.createConfirmChannel();
    channel.on('error', (error: Error) => this.logger.error(`RabbitMQ consumer channel error: ${error.message}`));
    channel.on('close', () => {
      if (this.channel === channel) this.channel = null;
    });

    try {
      await assertRabbitMqTopology(channel);
      await channel.prefetch(10);
      const consumer = await channel.consume(
        NOTIFICATIONS_QUEUE,
        (message) => {
          if (message) {
            void this.processMessage(channel, message).catch((error: unknown) => {
              this.logger.error(`RabbitMQ notification handler failed: ${this.errorMessage(error)}`);
            });
          }
        },
        { noAck: false },
      );
      this.consumerTag = consumer.consumerTag;
      return channel;
    } catch (error) {
      try {
        await channel.close();
      } catch (closeError) {
        this.logger.error(`Could not close the incomplete consumer channel: ${this.errorMessage(closeError)}`);
      }
      throw error;
    }
  }

  private async processMessage(channel: ConfirmChannel, message: ConsumeMessage): Promise<void> {
    let event: OutboxEnvelope;
    try {
      event = this.parseMessage(message);
    } catch (error) {
      this.logger.error(`Invalid RabbitMQ outbox message sent to dead-letter queue: ${this.errorMessage(error)}`);
      channel.nack(message, false, false);
      return;
    }

    try {
      await this.notifications.processOutboxEvent(event);
      channel.ack(message);
    } catch (error) {
      if (error instanceof InvalidOutboxMessageError) {
        this.logger.error(`Invalid outbox event ${event.id} sent to dead-letter queue: ${error.message}`);
        channel.nack(message, false, false);
        return;
      }

      const retries = this.retryCount(message);
      this.logger.error(`Notification event ${event.id} failed on delivery attempt ${retries + 1}: ${this.errorMessage(error)}`);
      if (retries >= MAX_DELIVERY_RETRIES) {
        channel.nack(message, false, false);
        return;
      }
      try {
        // Confirm the retry copy before acknowledging the original delivery.
        await this.scheduleRetry(channel, message, retries + 1);
        channel.ack(message);
      } catch (retryError) {
        this.logger.error(`Could not schedule retry for event ${event.id}: ${this.errorMessage(retryError)}`);
        channel.nack(message, false, true);
      }
    }
  }

  private parseMessage(message: ConsumeMessage): OutboxEnvelope {
    let parsed: unknown;
    try {
      parsed = JSON.parse(message.content.toString('utf8')) as unknown;
    } catch {
      throw new InvalidOutboxMessageError('Message is not valid JSON.');
    }
    if (!this.isRecord(parsed)) throw new InvalidOutboxMessageError('Outbox envelope must be an object.');
    if (
      typeof parsed.id !== 'string' ||
      typeof parsed.aggregateType !== 'string' ||
      typeof parsed.aggregateId !== 'string' ||
      typeof parsed.eventType !== 'string' ||
      !this.isJsonValue(parsed.payload)
    ) {
      throw new InvalidOutboxMessageError('Outbox envelope is missing required fields.');
    }
    if (message.properties.messageId && message.properties.messageId !== parsed.id) {
      throw new InvalidOutboxMessageError('Outbox event id does not match the AMQP message id.');
    }
    return {
      id: parsed.id,
      aggregateType: parsed.aggregateType,
      aggregateId: parsed.aggregateId,
      eventType: parsed.eventType,
      payload: parsed.payload,
    };
  }

  private async scheduleRetry(
    channel: ConfirmChannel,
    message: ConsumeMessage,
    retryCount: number,
  ): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      channel.sendToQueue(
        RETRY_QUEUE,
        message.content,
        {
          persistent: true,
          contentType: message.properties.contentType,
          messageId: message.properties.messageId,
          type: message.properties.type,
          headers: { ...message.properties.headers, [MAX_RETRY_HEADER]: retryCount },
        },
        (error) => (error ? reject(error) : resolve()),
      );
    });
  }

  private retryCount(message: ConsumeMessage): number {
    const value = message.properties.headers?.[MAX_RETRY_HEADER];
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  private isJsonValue(value: unknown): value is Prisma.JsonValue {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
    if (typeof value === 'number') return Number.isFinite(value);
    if (Array.isArray(value)) return value.every((item) => this.isJsonValue(item));
    return this.isRecord(value) && Object.values(value).every((item) => this.isJsonValue(item));
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'Unknown RabbitMQ or notification error.';
  }
}
