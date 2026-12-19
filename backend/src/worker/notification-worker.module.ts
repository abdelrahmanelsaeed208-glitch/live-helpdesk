import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '../database/prisma.module';
import { NotificationsRepository } from '../modules/notifications/notifications.repository';
import { NotificationsService } from '../modules/notifications/notifications.service';
import { NotificationConsumerService } from '../modules/notifications/rabbitmq/notification-consumer.service';
import { RabbitMqService } from '../modules/notifications/rabbitmq/rabbitmq.service';
import { validateWorkerEnvironment } from './worker-environment';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateWorkerEnvironment,
    }),
    PrismaModule,
  ],
  providers: [
    NotificationsRepository,
    NotificationsService,
    NotificationConsumerService,
    RabbitMqService,
  ],
})
export class NotificationWorkerModule {}
