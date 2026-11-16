import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { ChatHistoryQueryDto } from './dto/chat.dto';
import { ChatRepository } from './chat.repository';

@Injectable()
export class ChatService {
  constructor(private readonly chat: ChatRepository) {}

  async canAccessTicket(ticketId: string, userId: string): Promise<boolean> {
    const [user, ticket] = await Promise.all([
      this.chat.findActiveUser(userId),
      this.chat.findTicket(ticketId),
    ]);
    if (!user || !ticket) return false;
    return (
      user.role === UserRole.ADMIN ||
      (user.role === UserRole.CUSTOMER && ticket.customerId === user.id) ||
      (user.role === UserRole.AGENT && ticket.assignedAgentId === user.id)
    );
  }

  async createMessage(ticketId: string, message: string, senderId: string) {
    if (!(await this.canAccessTicket(ticketId, senderId))) {
      throw new NotFoundException('Ticket not found.');
    }
    const normalizedMessage = message.trim();
    if (!normalizedMessage) throw new BadRequestException('Chat message must not be empty.');
    return this.chat.createMessage({ ticketId, senderId, message: normalizedMessage });
  }

  async getMessages(ticketId: string, query: ChatHistoryQueryDto, userId: string) {
    if (!(await this.canAccessTicket(ticketId, userId))) {
      throw new NotFoundException('Ticket not found.');
    }
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const results = await this.chat.findMessages(ticketId, page, limit + 1);
    const hasMore = results.length > limit;
    return {
      items: results.slice(0, limit).reverse(),
      page,
      limit,
      hasMore,
    };
  }
}
