import { Injectable } from '@nestjs/common';
import { Prisma, TicketPriority, TicketStatus, UserRole } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';

@Injectable()
export class TicketsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findMany(where: Prisma.TicketWhereInput, page: number, limit: number) {
    return this.prisma.$transaction(
      async (transaction) => {
        const [total, items] = await Promise.all([
          transaction.ticket.count({ where }),
          transaction.ticket.findMany({
            where,
            skip: (page - 1) * limit,
            take: limit,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          }),
        ]);
        return { total, items };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  findById(id: string) {
    return this.prisma.ticket.findUnique({ where: { id } });
  }

  findActiveAgent(id: string) {
    return this.prisma.user.findFirst({
      where: { id, role: UserRole.AGENT, isActive: true },
      select: { id: true },
    });
  }

  async createTicket(input: {
    customerId: string;
    title: string;
    description: string;
    affectedDevice: string | null;
    businessImpact: string | null;
    stepsTried: string | null;
    priority: TicketPriority;
  }) {
    return this.prisma.$transaction(async (transaction) => {
      const customer = await transaction.user.findFirst({
        where: { id: input.customerId, role: UserRole.CUSTOMER, isActive: true },
        select: { id: true },
      });
      if (!customer) return null;

      const ticket = await transaction.ticket.create({ data: input });
      await this.writeEvent(transaction, 'TICKET_CREATED', ticket.id, {
        ticketId: ticket.id,
        customerId: ticket.customerId,
        title: ticket.title,
      });
      return ticket;
    });
  }

  async assignTicket(input: {
    ticketId: string;
    expectedAgentId: string | null;
    agentId: string;
    assignedById: string;
    eventType: 'TICKET_ASSIGNED' | 'TICKET_REASSIGNED';
    customerId: string;
  }) {
    return this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.ticket.updateMany({
        where: { id: input.ticketId, assignedAgentId: input.expectedAgentId },
        data: { assignedAgentId: input.agentId },
      });
      if (updated.count !== 1) return null;

      await transaction.ticketAssignment.create({
        data: {
          ticketId: input.ticketId,
          agentId: input.agentId,
          assignedById: input.assignedById,
        },
      });
      const ticket = await transaction.ticket.findUniqueOrThrow({ where: { id: input.ticketId } });
      await this.writeEvent(transaction, input.eventType, ticket.id, {
        ticketId: ticket.id,
        customerId: input.customerId,
        previousAgentId: input.expectedAgentId,
        assignedAgentId: input.agentId,
        assignedById: input.assignedById,
      });
      return ticket;
    });
  }

  async changeStatus(input: {
    ticketId: string;
    oldStatus: TicketStatus;
    newStatus: TicketStatus;
    changedById: string;
    customerId: string;
    resolvedAt: Date | null;
  }) {
    return this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.ticket.updateMany({
        where: { id: input.ticketId, status: input.oldStatus },
        data: { status: input.newStatus, resolvedAt: input.resolvedAt },
      });
      if (updated.count !== 1) return null;

      await transaction.ticketStatusHistory.create({
        data: {
          ticketId: input.ticketId,
          oldStatus: input.oldStatus,
          newStatus: input.newStatus,
          changedById: input.changedById,
        },
      });
      const ticket = await transaction.ticket.findUniqueOrThrow({ where: { id: input.ticketId } });
      await this.writeEvent(transaction, 'TICKET_STATUS_CHANGED', ticket.id, {
        ticketId: ticket.id,
        customerId: input.customerId,
        oldStatus: input.oldStatus,
        newStatus: input.newStatus,
        changedById: input.changedById,
      });
      return ticket;
    });
  }

  updatePriority(ticketId: string, priority: TicketPriority) {
    return this.prisma.ticket.update({ where: { id: ticketId }, data: { priority } });
  }

  findAssignments(ticketId: string) {
    return this.prisma.ticketAssignment.findMany({
      where: { ticketId },
      include: {
        agent: { select: { id: true, name: true, email: true } },
        assignedBy: { select: { id: true, name: true, email: true } },
      },
      orderBy: [{ assignedAt: 'desc' }, { id: 'desc' }],
    });
  }

  findStatusHistory(ticketId: string) {
    return this.prisma.ticketStatusHistory.findMany({
      where: { ticketId },
      include: { changedBy: { select: { id: true, name: true, email: true } } },
      orderBy: [{ changedAt: 'desc' }, { id: 'desc' }],
    });
  }

  private writeEvent(
    transaction: Prisma.TransactionClient,
    eventType: string,
    aggregateId: string,
    payload: Prisma.InputJsonObject,
  ) {
    const eventId = randomUUID();
    return transaction.outboxEvent.create({
      data: {
        id: eventId,
        aggregateType: 'Ticket',
        aggregateId,
        eventType,
        payload: { ...payload, eventId },
      },
    });
  }
}
