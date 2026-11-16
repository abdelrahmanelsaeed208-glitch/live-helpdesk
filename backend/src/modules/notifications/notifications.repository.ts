import { Injectable } from '@nestjs/common';
import { Notification, Prisma, UserRole } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

@Injectable()
export class NotificationsRepository {
  constructor(private readonly prisma: PrismaService) {}

  listForUser(userId: string, page: number, limit: number) {
    return this.prisma.$transaction(
      async (transaction) => {
        const [items, total, unreadCount] = await Promise.all([
          transaction.notification.findMany({
            where: { userId },
            skip: (page - 1) * limit,
            take: limit,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          }),
          transaction.notification.count({ where: { userId } }),
          transaction.notification.count({ where: { userId, readAt: null } }),
        ]);
        return { items, total, unreadCount };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  findActiveAdminIds() {
    return this.prisma.user.findMany({
      where: { role: UserRole.ADMIN, isActive: true },
      select: { id: true },
    });
  }

  findTicketRecipients(ticketId: string) {
    return this.prisma.ticket.findUnique({
      where: { id: ticketId },
      select: { customerId: true, assignedAgentId: true },
    });
  }

  async findActiveUserIds(userIds: string[]): Promise<string[]> {
    if (userIds.length === 0) return [];
    const users = await this.prisma.user.findMany({
      where: { id: { in: userIds }, isActive: true },
      select: { id: true },
    });
    return users.map((user) => user.id);
  }

  createForUsers(
    notifications: Array<{
      userId: string;
      eventId: string;
      type: string;
      title: string;
      body: string;
      data: Prisma.InputJsonObject;
    }>,
  ) {
    return this.prisma.notification.createMany({
      data: notifications,
      skipDuplicates: true,
    });
  }

  async markRead(id: string, userId: string): Promise<Notification | null> {
    await this.prisma.notification.updateMany({
      where: { id, userId, readAt: null },
      data: { readAt: new Date() },
    });
    return this.prisma.notification.findFirst({ where: { id, userId } });
  }

  markAllRead(userId: string) {
    return this.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });
  }
}
