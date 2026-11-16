import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, TicketPriority, TicketStatus, UserRole } from '@prisma/client';
import type { AuthenticatedUser } from '../auth/dto/auth.dto';
import type {
  AssignTicketDto,
  CreateTicketDto,
  TicketListQueryDto,
  UpdateTicketPriorityDto,
  UpdateTicketStatusDto,
} from './dto/ticket.dto';
import { TicketsRepository } from './tickets.repository';

@Injectable()
export class TicketsService {
  constructor(private readonly tickets: TicketsRepository) {}

  async list(query: TicketListQueryDto, user: AuthenticatedUser) {
    const where: Prisma.TicketWhereInput = {};
    if (user.role === UserRole.CUSTOMER) where.customerId = user.id;
    else if (user.role === UserRole.AGENT) where.assignedAgentId = user.id;
    else if (user.role !== UserRole.ADMIN) throw new ForbiddenException();

    if (query.status) where.status = query.status;
    if (query.priority) where.priority = query.priority;
    if (query.search?.trim()) {
      where.OR = [
        { title: { contains: query.search.trim(), mode: 'insensitive' } },
        { description: { contains: query.search.trim(), mode: 'insensitive' } },
      ];
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const { items, total } = await this.tickets.findMany(where, page, limit);
    return {
      items,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      hasMore: page * limit < total,
    };
  }

  async getById(ticketId: string, user: AuthenticatedUser) {
    return this.getAccessibleTicket(ticketId, user);
  }

  async create(input: CreateTicketDto, user: AuthenticatedUser) {
    let customerId: string;
    if (user.role === UserRole.CUSTOMER) {
      customerId = user.id;
    } else if (user.role === UserRole.ADMIN) {
      if (!input.customerId) {
        throw new BadRequestException('Select a customer for this ticket.');
      }
      customerId = input.customerId;
    } else {
      throw new ForbiddenException('Only customers and admins can create tickets.');
    }
    const ticket = await this.tickets.createTicket({
      customerId,
      title: input.title.trim(),
      description: input.description.trim(),
      affectedDevice: input.affectedDevice?.trim() || null,
      businessImpact: input.businessImpact?.trim() || null,
      stepsTried: input.stepsTried?.trim() || null,
      priority: input.priority ?? TicketPriority.MEDIUM,
    });
    if (!ticket) throw new NotFoundException('Active customer not found.');
    return ticket;
  }

  async assign(ticketId: string, input: AssignTicketDto, user: AuthenticatedUser) {
    if (user.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Only admins can assign tickets.');
    }
    const ticket = await this.getAccessibleTicket(ticketId, user);
    const agent = await this.tickets.findActiveAgent(input.agentId);
    if (!agent) throw new NotFoundException('Active agent not found.');
    if (ticket.assignedAgentId === agent.id) return ticket;

    const assigned = await this.tickets.assignTicket({
      ticketId,
      expectedAgentId: ticket.assignedAgentId,
      agentId: agent.id,
      assignedById: user.id,
      eventType: ticket.assignedAgentId ? 'TICKET_REASSIGNED' : 'TICKET_ASSIGNED',
      customerId: ticket.customerId,
    });
    if (!assigned) throw new ConflictException('Ticket assignment changed; reload and try again.');
    return assigned;
  }

  async changeStatus(ticketId: string, input: UpdateTicketStatusDto, user: AuthenticatedUser) {
    const ticket = await this.getAccessibleTicket(ticketId, user);
    this.assertAgentOrAdmin(ticket, user);

    // Keep ticket lifecycle changes explicit so invalid transitions never reach persistence.
    const allowed =
      (ticket.status === TicketStatus.OPEN && input.status === TicketStatus.IN_PROGRESS) ||
      (ticket.status === TicketStatus.IN_PROGRESS && input.status === TicketStatus.RESOLVED) ||
      (ticket.status === TicketStatus.RESOLVED &&
        input.status === TicketStatus.IN_PROGRESS &&
        user.role === UserRole.ADMIN);
    if (!allowed) {
      throw new BadRequestException(`Status transition ${ticket.status} -> ${input.status} is not allowed.`);
    }

    const updated = await this.tickets.changeStatus({
      ticketId,
      oldStatus: ticket.status,
      newStatus: input.status,
      changedById: user.id,
      customerId: ticket.customerId,
      resolvedAt: input.status === TicketStatus.RESOLVED ? new Date() : null,
    });
    if (!updated) throw new ConflictException('Ticket status changed; reload and try again.');
    return updated;
  }

  async changePriority(ticketId: string, input: UpdateTicketPriorityDto, user: AuthenticatedUser) {
    const ticket = await this.getAccessibleTicket(ticketId, user);
    this.assertAgentOrAdmin(ticket, user);
    return this.tickets.updatePriority(ticketId, input.priority);
  }

  async assignmentHistory(ticketId: string, user: AuthenticatedUser) {
    await this.getAccessibleTicket(ticketId, user);
    return this.tickets.findAssignments(ticketId);
  }

  async statusHistory(ticketId: string, user: AuthenticatedUser) {
    await this.getAccessibleTicket(ticketId, user);
    return this.tickets.findStatusHistory(ticketId);
  }

  private async getAccessibleTicket(ticketId: string, user: AuthenticatedUser) {
    const ticket = await this.tickets.findById(ticketId);
    if (!ticket) throw new NotFoundException('Ticket not found.');
    const canAccess =
      user.role === UserRole.ADMIN ||
      (user.role === UserRole.CUSTOMER && ticket.customerId === user.id) ||
      (user.role === UserRole.AGENT && ticket.assignedAgentId === user.id);
    if (!canAccess) throw new NotFoundException('Ticket not found.');
    return ticket;
  }

  private assertAgentOrAdmin(
    ticket: { assignedAgentId: string | null },
    user: AuthenticatedUser,
  ): void {
    const isAdmin = user.role === UserRole.ADMIN;
    const isAssignedAgent =
      user.role === UserRole.AGENT && ticket.assignedAgentId === user.id;
    if (!isAdmin && !isAssignedAgent) {
      throw new ForbiddenException('Only the assigned agent or an admin can modify this ticket.');
    }
  }
}
