import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as amqp from 'amqplib';

@Injectable()
export class RabbitMqService implements OnModuleDestroy {
  private readonly logger = new Logger(RabbitMqService.name);
  private connection: amqp.ChannelModel | null = null;
  private connecting: Promise<amqp.ChannelModel> | null = null;

  constructor(private readonly config: ConfigService) {}

  async createConfirmChannel(): Promise<amqp.ConfirmChannel> {
    const connection = await this.getConnection();
    return connection.createConfirmChannel();
  }

  async onModuleDestroy(): Promise<void> {
    const connection = this.connection;
    this.connection = null;
    if (connection) await connection.close();
  }

  private async getConnection(): Promise<amqp.ChannelModel> {
    if (this.connection) return this.connection;
    if (this.connecting) return this.connecting;

    this.connecting = amqp
      .connect(this.config.getOrThrow<string>('RABBITMQ_URL'))
      .then((connection) => {
        this.connection = connection;
        connection.on('error', (error: Error) => {
          this.logger.error(`RabbitMQ connection error: ${error.message}`);
        });
        connection.on('close', () => {
          if (this.connection === connection) this.connection = null;
        });
        return connection;
      })
      .finally(() => {
        this.connecting = null;
      });

    return this.connecting;
  }
}
