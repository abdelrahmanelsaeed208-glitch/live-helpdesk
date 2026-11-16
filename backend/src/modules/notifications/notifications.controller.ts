import { Controller, Get, Param, ParseUUIDPipe, Patch, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { AuthenticatedUser } from '../auth/dto/auth.dto';
import { JwtAuthGuard } from '../auth/strategies/jwt-auth.guard';
import { RolesGuard } from '../auth/strategies/roles.guard';
import { NotificationListQueryDto } from './dto/notification.dto';
import { NotificationsService } from './notifications.service';

type AuthenticatedRequest = Request & { user: AuthenticatedUser };

@ApiTags('notifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: "List the authenticated user's notifications" })
  list(@Query() query: NotificationListQueryDto, @Req() request: AuthenticatedRequest) {
    return this.notifications.list(query, request.user.id);
  }

  @Patch('read-all')
  @ApiOperation({ summary: 'Mark all of the authenticated user’s notifications as read' })
  markAllRead(@Req() request: AuthenticatedRequest) {
    return this.notifications.markAllRead(request.user.id);
  }

  @Patch(':notificationId/read')
  @ApiOperation({ summary: 'Mark one owned notification as read' })
  markRead(
    @Param('notificationId', ParseUUIDPipe) notificationId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.notifications.markRead(notificationId, request.user.id);
  }
}
