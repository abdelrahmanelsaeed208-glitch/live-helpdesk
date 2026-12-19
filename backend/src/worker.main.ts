import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NotificationWorkerModule } from './worker/notification-worker.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(NotificationWorkerModule, {
    bufferLogs: true,
  });
  app.enableShutdownHooks();
  new Logger('NotificationWorker').log('Live Helpdesk notification worker started.');
}

void bootstrap().catch((error: unknown) => {
  const logger = new Logger('NotificationWorker');
  logger.error(
    error instanceof Error ? error.stack ?? error.message : 'Unknown worker startup error.',
  );
  process.exitCode = 1;
});
