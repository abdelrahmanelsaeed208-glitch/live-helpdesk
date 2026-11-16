import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../../database/prisma.module';
import { NotificationsController } from './notifications.controller';
import { NotificationsRepository } from './notifications.repository';
import { NotificationsService } from './notifications.service';
import { OutboxPublisherService } from './outbox/outbox-publisher.service';
import { OutboxRepository } from './outbox/outbox.repository';
import { NotificationConsumerService } from './rabbitmq/notification-consumer.service';
import { RabbitMqService } from './rabbitmq/rabbitmq.service';

@Module({
  imports: [AuthModule, PrismaModule],
  controllers: [NotificationsController],
  providers: [
    NotificationsRepository,
    NotificationsService,
    OutboxRepository,
    OutboxPublisherService,
    NotificationConsumerService,
    RabbitMqService,
  ],
})
export class NotificationsModule {}
