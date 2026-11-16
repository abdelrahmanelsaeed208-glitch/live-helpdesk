import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';

export class JoinTicketRoomDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  ticketId!: string;
}

export class SendChatMessageDto extends JoinTicketRoomDto {
  @ApiProperty({ minLength: 1, maxLength: 5000 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  message!: string;
}

export class ChatHistoryQueryDto {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @Type(() => Number)
  @Min(1)
  @Max(10000)
  @IsInt()
  page = 1;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @Type(() => Number)
  @Min(1)
  @Max(100)
  @IsInt()
  limit = 20;
}
