import { Controller, Get, Param, ParseUUIDPipe, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { AuthenticatedUser } from '../auth/dto/auth.dto';
import { JwtAuthGuard } from '../auth/strategies/jwt-auth.guard';
import { RolesGuard } from '../auth/strategies/roles.guard';
import { ChatHistoryQueryDto } from './dto/chat.dto';
import { ChatService } from './chat.service';

type AuthenticatedRequest = Request & { user: AuthenticatedUser };

@ApiTags('chat')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('chat/tickets')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get(':ticketId/messages')
  @ApiOperation({ summary: 'Get paginated chat history for an accessible ticket' })
  messages(
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @Query() query: ChatHistoryQueryDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.chat.getMessages(ticketId, query, request.user.id);
  }
}
