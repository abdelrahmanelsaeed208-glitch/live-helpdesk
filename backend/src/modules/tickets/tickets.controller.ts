import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { AuthenticatedUser } from '../auth/dto/auth.dto';
import { JwtAuthGuard } from '../auth/strategies/jwt-auth.guard';
import { Roles } from '../auth/strategies/roles.decorator';
import { RolesGuard } from '../auth/strategies/roles.guard';
import {
  AssignTicketDto,
  CreateTicketDto,
  TicketListQueryDto,
  UpdateTicketPriorityDto,
  UpdateTicketStatusDto,
} from './dto/ticket.dto';
import { TicketsService } from './tickets.service';

type AuthenticatedRequest = Request & { user: AuthenticatedUser };

@ApiTags('tickets')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('tickets')
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}

  @Post()
  @Roles(UserRole.CUSTOMER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Create a ticket for the authenticated customer or on behalf of a customer as an admin' })
  create(@Body() input: CreateTicketDto, @Req() request: AuthenticatedRequest) {
    return this.tickets.create(input, request.user);
  }

  @Get()
  @ApiOperation({ summary: 'List tickets visible to the authenticated user' })
  list(@Query() query: TicketListQueryDto, @Req() request: AuthenticatedRequest) {
    return this.tickets.list(query, request.user);
  }

  @Get(':ticketId')
  @ApiOperation({ summary: 'Get a ticket visible to the authenticated user' })
  getById(
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.tickets.getById(ticketId, request.user);
  }

  @Get(':ticketId/assignments')
  @ApiOperation({ summary: 'Get assignment history for an accessible ticket' })
  assignmentHistory(
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.tickets.assignmentHistory(ticketId, request.user);
  }

  @Get(':ticketId/status-history')
  @ApiOperation({ summary: 'Get status history for an accessible ticket' })
  statusHistory(
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.tickets.statusHistory(ticketId, request.user);
  }

  @Patch(':ticketId/assignment')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Assign or reassign a ticket to an active agent' })
  assign(
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body() input: AssignTicketDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.tickets.assign(ticketId, input, request.user);
  }

  @Patch(':ticketId/status')
  @Roles(UserRole.AGENT, UserRole.ADMIN)
  @ApiOperation({ summary: 'Change a ticket status using an allowed transition' })
  changeStatus(
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body() input: UpdateTicketStatusDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.tickets.changeStatus(ticketId, input, request.user);
  }

  @Patch(':ticketId/priority')
  @Roles(UserRole.AGENT, UserRole.ADMIN)
  @ApiOperation({ summary: 'Change a ticket priority' })
  changePriority(
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Body() input: UpdateTicketPriorityDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.tickets.changePriority(ticketId, input, request.user);
  }
}
