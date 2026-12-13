import { NotFoundException, UsePipes, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  WsException,
} from '@nestjs/websockets';
import { JsonWebTokenError } from 'jsonwebtoken';
import { NeonTokenVerifier } from '../auth/strategies/neon-token-verifier';
import { Namespace, Socket } from 'socket.io';
import { parseCorsOrigins } from '../../config/cors-origins';
import { PrismaService } from '../../database/prisma.service';
import { ChatService } from './chat.service';
import { JoinTicketRoomDto, SendChatMessageDto } from './dto/chat.dto';

type ChatSocket = Socket & { data: { userId?: string } };

@WebSocketGateway({ namespace: '/chat' })
@UsePipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }))
export class ChatGateway implements OnGatewayConnection {
  @WebSocketServer()
  server!: Namespace;

  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly chat: ChatService,
    private readonly config: ConfigService,
    private readonly neonTokens: NeonTokenVerifier,
  ) {}

  async handleConnection(client: ChatSocket): Promise<void> {
    const allowedOrigins = parseCorsOrigins(this.config.getOrThrow<string>('CORS_ORIGIN'));
    if (!client.handshake.headers.origin || !allowedOrigins.includes(client.handshake.headers.origin)) {
      client.emit('chat:error', { code: 'UNAUTHORIZED' });
      client.disconnect(true);
      return;
    }

    const token = this.getAccessToken(client);
    if (!token) {
      client.emit('chat:error', { code: 'UNAUTHORIZED' });
      client.disconnect(true);
      return;
    }

    let user: { id: string } | null = null;
    try {
      const payload = await this.jwt.verifyAsync<{ sub?: string }>(token);
      if (payload.sub) {
        user = await this.prisma.user.findFirst({
          where: { id: payload.sub, isActive: true },
          select: { id: true },
        });
      }
    } catch (error) {
      if (!(error instanceof JsonWebTokenError)) throw error;
    }

    if (!user) {
      try {
        const claims = await this.neonTokens.verify(token);
        user = await this.prisma.user.findFirst({
          where: { neonAuthUserId: claims.sub, isActive: true },
          select: { id: true },
        });
      } catch {
        user = null;
      }
    }

    if (!user) {
      client.emit('chat:error', { code: 'UNAUTHORIZED' });
      client.disconnect(true);
      return;
    }
    client.data.userId = user.id;
    client.emit('chat:ready');
  }

  @SubscribeMessage('ticket:join')
  async joinTicket(
    @ConnectedSocket() client: ChatSocket,
    @MessageBody() input: JoinTicketRoomDto,
  ): Promise<void> {
    const userId = this.requireUserId(client);
    if (!(await this.chat.canAccessTicket(input.ticketId, userId))) {
      throw new WsException('Ticket not found.');
    }
    await client.join(this.roomName(input.ticketId));
    client.emit('ticket:joined', { ticketId: input.ticketId });
  }

  @SubscribeMessage('ticket:leave')
  async leaveTicket(
    @ConnectedSocket() client: ChatSocket,
    @MessageBody() input: JoinTicketRoomDto,
  ): Promise<void> {
    await client.leave(this.roomName(input.ticketId));
    client.emit('ticket:left', { ticketId: input.ticketId });
  }

  @SubscribeMessage('chat:send')
  async sendMessage(
    @ConnectedSocket() client: ChatSocket,
    @MessageBody() input: SendChatMessageDto,
  ): Promise<void> {
    const userId = this.requireUserId(client);
    const room = this.roomName(input.ticketId);
    if (!client.rooms.has(room)) throw new WsException('Join the ticket before sending messages.');

    let message;
    try {
      message = await this.chat.createMessage(input.ticketId, input.message, userId);
    } catch (error) {
      if (error instanceof NotFoundException) {
        await client.leave(room);
        client.emit('ticket:access-revoked', { ticketId: input.ticketId });
        throw new WsException('Ticket not found.');
      }
      throw error;
    }

    const recipients = await this.server.in(room).fetchSockets();
    for (const recipient of recipients) {
      // Recheck access on delivery because a user's ticket assignment may have changed.
      const recipientId = (recipient.data as { userId?: string }).userId;
      if (!recipientId || !(await this.chat.canAccessTicket(input.ticketId, recipientId))) {
        await recipient.leave(room);
        recipient.emit('ticket:access-revoked', { ticketId: input.ticketId });
        continue;
      }
      recipient.emit('chat:message', message);
    }
  }

  private requireUserId(client: ChatSocket): string {
    if (!client.data.userId) throw new WsException('Unauthorized.');
    return client.data.userId;
  }

  private roomName(ticketId: string): string {
    return `ticket:${ticketId}`;
  }

  private getAccessToken(client: ChatSocket): string | null {
    const authorization = client.handshake.headers.authorization;
    if (authorization?.startsWith('Bearer ')) return authorization.slice(7);

    const cookieHeader = client.handshake.headers.cookie;
    if (!cookieHeader) return null;
    const accessCookie = cookieHeader.split(';').map((cookie) => cookie.trim())
      .find((cookie) => cookie.startsWith('access_token='));
    return accessCookie?.slice('access_token='.length) || null;
  }
}
