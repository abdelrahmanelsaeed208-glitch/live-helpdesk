import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { resolve } from 'node:path';
import { ChatModule } from './modules/chat/chat.module';
import { AuthModule } from './modules/auth/auth.module';
import { AppController } from './app.controller';
import { PrismaModule } from './database/prisma.module';
import { validateEnvironment } from './config/environment';
import { TicketsModule } from './modules/tickets/tickets.module';
import { NotificationsModule } from './modules/notifications/notifications.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: resolve(__dirname, '..', '..', '.env'),
      validate: validateEnvironment,
    }),
    PrismaModule,
    AuthModule,
    TicketsModule,
    ChatModule,
    NotificationsModule,
  ],
  controllers: [AppController],
})
export class AppModule {}
