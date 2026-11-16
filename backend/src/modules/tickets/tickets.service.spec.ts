import { Test } from '@nestjs/testing';
import { NotFoundException, ForbiddenException, BadRequestException } from '@nestjs/common';
import { TicketPriority, TicketStatus, UserRole } from '@prisma/client';
import type { AuthenticatedUser } from '../auth/dto/auth.dto';
import { CreateTicketDto, TicketListQueryDto } from './dto/ticket.dto';
import { TicketsRepository } from './tickets.repository';
import { TicketsService } from './tickets.service';

describe('TicketsService', () => {
  const customer: AuthenticatedUser = {
    id: 'customer-id',
    name: 'Customer',
    email: 'customer@example.com',
    role: UserRole.CUSTOMER,
    createdAt: new Date('2026-10-01T10:00:00.000Z'),
    updatedAt: new Date('2026-10-01T10:00:00.000Z'),
  };
  const agent: AuthenticatedUser = {
    ...customer,
    id: 'agent-id',
    name: 'Agent',
    email: 'agent@example.com',
    role: UserRole.AGENT,
  };
  const admin: AuthenticatedUser = {
    ...customer,
    id: 'admin-id',
    name: 'Admin',
    email: 'admin@example.com',
    role: UserRole.ADMIN,
  };
  const ticket = {
    id: 'ticket-id',
    title: 'Unable to access my account',
    description: 'I cannot sign in to my account after resetting my password.',
    status: TicketStatus.OPEN,
    priority: TicketPriority.MEDIUM,
    customerId: customer.id,
    assignedAgentId: agent.id,
    createdAt: new Date('2026-11-01T10:00:00.000Z'),
    updatedAt: new Date('2026-11-01T10:00:00.000Z'),
    resolvedAt: null,
  };
  let service: TicketsService;
  let repository: {
    findMany: jest.Mock;
    findById: jest.Mock;
    findActiveAgent: jest.Mock;
    createTicket: jest.Mock;
    assignTicket: jest.Mock;
    changeStatus: jest.Mock;
    updatePriority: jest.Mock;
    findAssignments: jest.Mock;
    findStatusHistory: jest.Mock;
  };

  beforeEach(async () => {
    repository = {
      findMany: jest.fn().mockResolvedValue({ items: [], total: 0 }),
      findById: jest.fn().mockResolvedValue(ticket),
      findActiveAgent: jest.fn().mockResolvedValue({ id: agent.id }),
      createTicket: jest.fn().mockResolvedValue(ticket),
      assignTicket: jest.fn().mockResolvedValue(ticket),
      changeStatus: jest.fn().mockResolvedValue(ticket),
      updatePriority: jest.fn().mockResolvedValue(ticket),
      findAssignments: jest.fn().mockResolvedValue([]),
      findStatusHistory: jest.fn().mockResolvedValue([]),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        TicketsService,
        { provide: TicketsRepository, useValue: repository },
      ],
    }).compile();
    service = moduleRef.get(TicketsService);
  });

  it('scopes customer and agent lists to their own tickets', async () => {
    await service.list(new TicketListQueryDto(), customer);
    expect(repository.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ customerId: customer.id }),
      1,
      20,
    );

    await service.list(new TicketListQueryDto(), agent);
    expect(repository.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ assignedAgentId: agent.id }),
      1,
      20,
    );
  });

  it('returns total-count pagination metadata for the filtered ticket list', async () => {
    repository.findMany.mockResolvedValue({ items: [ticket], total: 41 });
    const query = Object.assign(new TicketListQueryDto(), {
      status: TicketStatus.OPEN,
      priority: TicketPriority.HIGH,
      search: 'account',
      page: 2,
      limit: 20,
    });

    const result = await service.list(query, admin);

    expect(repository.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        status: TicketStatus.OPEN,
        priority: TicketPriority.HIGH,
        OR: [
          { title: { contains: 'account', mode: 'insensitive' } },
          { description: { contains: 'account', mode: 'insensitive' } },
        ],
      }),
      2,
      20,
    );
    expect(result).toEqual({
      items: [ticket],
      page: 2,
      limit: 20,
      total: 41,
      totalPages: 3,
      hasMore: true,
    });
  });

  it('hides tickets outside the customer or agent scope', async () => {
    repository.findById.mockResolvedValue({ ...ticket, customerId: 'another-customer' });
    await expect(service.getById(ticket.id, customer)).rejects.toThrow(NotFoundException);

    repository.findById.mockResolvedValue({ ...ticket, assignedAgentId: 'another-agent' });
    await expect(service.getById(ticket.id, agent)).rejects.toThrow(NotFoundException);
  });

  it('allows customers to create detailed tickets with their selected priority', async () => {
    const input: CreateTicketDto = {
      title: '  Account access issue ',
      description: '  I cannot sign in to my account after resetting my password. ',
      affectedDevice: '  Work laptop  ',
      businessImpact: '  Cannot join customer calls  ',
      stepsTried: '  Restarted the laptop  ',
      priority: TicketPriority.HIGH,
    };

    await expect(service.create(input, agent)).rejects.toThrow(ForbiddenException);
    expect(repository.createTicket).not.toHaveBeenCalled();

    await service.create(input, customer);
    expect(repository.createTicket).toHaveBeenCalledWith({
      customerId: customer.id,
      title: 'Account access issue',
      description: 'I cannot sign in to my account after resetting my password.',
      affectedDevice: 'Work laptop',
      businessImpact: 'Cannot join customer calls',
      stepsTried: 'Restarted the laptop',
      priority: TicketPriority.HIGH,
    });

    await service.create({ ...input, customerId: 'another-customer-id' }, customer);
    expect(repository.createTicket).toHaveBeenLastCalledWith(
      expect.objectContaining({ customerId: customer.id }),
    );
  });

  it('defaults the ticket priority to medium when it is omitted', async () => {
    await service.create({
      title: 'Account access issue',
      description: 'I cannot sign in to my account after resetting my password.',
    }, customer);
    expect(repository.createTicket).toHaveBeenCalledWith(
      expect.objectContaining({ priority: TicketPriority.MEDIUM }),
    );
  });

  it('allows admins to create tickets only for active customers', async () => {
    const input: CreateTicketDto = {
      customerId: customer.id,
      title: 'Account access issue',
      description: 'Customer cannot access the account after a reset.',
    };

    await expect(service.create(input, admin)).resolves.toEqual(ticket);
    expect(repository.createTicket).toHaveBeenCalledWith({
      customerId: customer.id,
      title: input.title,
      description: input.description,
      affectedDevice: null,
      businessImpact: null,
      stepsTried: null,
      priority: TicketPriority.MEDIUM,
    });

    await expect(service.create({ ...input, customerId: undefined }, admin)).rejects.toThrow(
      'Select a customer for this ticket.',
    );
    repository.createTicket.mockResolvedValue(null);
    await expect(service.create(input, admin)).rejects.toThrow(NotFoundException);
  });

  it('limits assignment and reassignment to admins and records the appropriate event', async () => {
    await expect(service.assign(ticket.id, { agentId: agent.id }, agent)).rejects.toThrow(
      ForbiddenException,
    );

    repository.findById.mockResolvedValue({ ...ticket, assignedAgentId: null });
    await service.assign(ticket.id, { agentId: agent.id }, admin);
    expect(repository.assignTicket).toHaveBeenLastCalledWith(
      expect.objectContaining({ eventType: 'TICKET_ASSIGNED', assignedById: admin.id }),
    );

    repository.findActiveAgent.mockResolvedValue({ id: 'next-agent-id' });
    repository.findById.mockResolvedValue(ticket);
    await service.assign(ticket.id, { agentId: 'next-agent-id' }, admin);
    expect(repository.assignTicket).toHaveBeenLastCalledWith(
      expect.objectContaining({ eventType: 'TICKET_REASSIGNED' }),
    );
  });

  it('allows standard status transitions for an assigned agent', async () => {
    await service.changeStatus(ticket.id, { status: TicketStatus.IN_PROGRESS }, agent);
    expect(repository.changeStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        oldStatus: TicketStatus.OPEN,
        newStatus: TicketStatus.IN_PROGRESS,
        changedById: agent.id,
      }),
    );
  });

  it('prevents agents from reopening resolved tickets and allows admins to do so', async () => {
    repository.findById.mockResolvedValue({ ...ticket, status: TicketStatus.RESOLVED });
    await expect(
      service.changeStatus(ticket.id, { status: TicketStatus.IN_PROGRESS }, agent),
    ).rejects.toThrow(BadRequestException);
    expect(repository.changeStatus).not.toHaveBeenCalled();

    await service.changeStatus(ticket.id, { status: TicketStatus.IN_PROGRESS }, admin);
    expect(repository.changeStatus).toHaveBeenCalledWith(
      expect.objectContaining({ newStatus: TicketStatus.IN_PROGRESS, resolvedAt: null }),
    );
  });

  it('rejects invalid status jumps and restricts priority changes to agents and admins', async () => {
    await expect(
      service.changeStatus(ticket.id, { status: TicketStatus.RESOLVED }, agent),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.changePriority(ticket.id, { priority: TicketPriority.HIGH }, customer),
    ).rejects.toThrow(ForbiddenException);
    expect(repository.updatePriority).not.toHaveBeenCalled();
  });

  it('requires an active agent before assigning a ticket', async () => {
    repository.findActiveAgent.mockResolvedValue(null);
    await expect(
      service.assign(ticket.id, { agentId: 'missing-agent-id' }, admin),
    ).rejects.toThrow(NotFoundException);
  });
});
