import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';

@Injectable()
export class ChatRepository {
  constructor(private readonly prisma: PrismaService) {}

  findActiveUser(id: string) {
    return this.prisma.user.findFirst({
      where: { id, isActive: true },
      select: { id: true, role: true },
    });
  }

  findTicket(id: string) {
    return this.prisma.ticket.findUnique({
      where: { id },
      select: { id: true, customerId: true, assignedAgentId: true },
    });
  }

  async createMessage(input: { ticketId: string; senderId: string; message: string }) {
    return this.prisma.$transaction(async (transaction) => {
      const id = randomUUID();
      const eventId = randomUUID();
      const message = await transaction.chatMessage.create({
        data: { id, ...input },
        include: { sender: { select: { id: true, name: true } } },
      });
      await transaction.outboxEvent.create({
        data: {
          id: eventId,
          aggregateType: 'Ticket',
          aggregateId: input.ticketId,
          eventType: 'CHAT_MESSAGE_CREATED',
          payload: {
            eventId,
            ticketId: input.ticketId,
            messageId: message.id,
            senderId: input.senderId,
            message: input.message,
            createdAt: message.createdAt.toISOString(),
          },
        },
      });
      return message;
    });
  }

  findMessages(ticketId: string, page: number, limit: number) {
    return this.prisma.chatMessage.findMany({
      where: { ticketId },
      include: { sender: { select: { id: true, name: true } } },
      skip: (page - 1) * limit,
      take: limit,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }
}
