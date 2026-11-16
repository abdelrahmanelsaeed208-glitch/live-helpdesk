import { ConfirmChannel } from 'amqplib';
import {
  DEAD_EXCHANGE,
  DEAD_QUEUE,
  EVENTS_EXCHANGE,
  NOTIFICATIONS_QUEUE,
  RETRY_QUEUE,
  RETRY_TTL_MS,
} from './rabbitmq.constants';

export async function assertRabbitMqTopology(channel: ConfirmChannel): Promise<void> {
  await channel.assertExchange(EVENTS_EXCHANGE, 'topic', { durable: true });
  await channel.assertExchange(DEAD_EXCHANGE, 'topic', { durable: true });
  await channel.assertQueue(DEAD_QUEUE, { durable: true });
  await channel.bindQueue(DEAD_QUEUE, DEAD_EXCHANGE, '#');
  await channel.assertQueue(RETRY_QUEUE, {
    durable: true,
    arguments: {
      'x-message-ttl': RETRY_TTL_MS,
      'x-dead-letter-exchange': EVENTS_EXCHANGE,
      'x-dead-letter-routing-key': 'notifications.retry',
    },
  });
  await channel.assertQueue(NOTIFICATIONS_QUEUE, {
    durable: true,
    arguments: {
      'x-dead-letter-exchange': DEAD_EXCHANGE,
      'x-dead-letter-routing-key': 'notifications.dead',
    },
  });
  await channel.bindQueue(NOTIFICATIONS_QUEUE, EVENTS_EXCHANGE, '#');
}
