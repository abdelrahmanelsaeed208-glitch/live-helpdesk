import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UserRole } from '@prisma/client';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import {
  AuthenticatedUser,
  AuthSession,
  LoginDto,
  RegisterDto,
  UpdateManagedUserDto,
  UpdateProfileDto,
  UserListQueryDto,
  LinkNeonIdentityDto,
} from './dto/auth.dto';
import { AuthCsrfGuard } from './strategies/auth-csrf.guard';
import { JwtAuthGuard } from './strategies/jwt-auth.guard';
import { Roles } from './strategies/roles.decorator';
import { RolesGuard } from './strategies/roles.guard';
import { NeonTokenVerifier } from './strategies/neon-token-verifier';

type AuthenticatedRequest = Request & { user: AuthenticatedUser };

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
    private readonly neonTokens: NeonTokenVerifier,
  ) {}

  @Post('register')
  @UseGuards(AuthCsrfGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Create an account' })
  async register(@Body() dto: RegisterDto, @Res({ passthrough: true }) response: Response) {
    const result = await this.authService.register(dto);
    this.setSessionCookies(response, result);
    return { user: result.user };
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Sign in' })
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) response: Response) {
    const result = await this.authService.login(dto);
    this.setSessionCookies(response, result);
    return { user: result.user };
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthCsrfGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Rotate the refresh token and issue a new access token' })
  async refresh(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const result = await this.authService.refresh(request.cookies?.refresh_token);
    this.setSessionCookies(response, result);
    return { user: result.user };
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(AuthCsrfGuard)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.authService.logout(request.cookies?.refresh_token);
    this.clearSessionCookies(response);
  }

  @Post('neon/link')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, AuthCsrfGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Link a verified Neon Auth identity to the signed-in helpdesk account' })
  async linkNeonIdentity(@Body() input: LinkNeonIdentityDto, @Req() request: AuthenticatedRequest) {
    const claims = await this.neonTokens.verify(input.token);
    return { user: await this.authService.linkNeonIdentity(request.user.id, claims) };
  }

  @Post('neon/link')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, AuthCsrfGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Link verified Neon Auth identity to signed-in helpdesk account' })
  async linkNeonIdentity(@Body() input: LinkNeonIdentityDto, @Req() request: AuthenticatedRequest) {
    const claims = await this.neonTokens.verify(input.token);
    return { user: await this.authService.linkNeonIdentity(request.user.id, claims) };
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  me(@Req() request: AuthenticatedRequest) {
    return { user: request.user };
  }

  @Patch('profile')
  @UseGuards(JwtAuthGuard, AuthCsrfGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update the authenticated user profile' })
  async updateProfile(
    @Body() input: UpdateProfileDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.updateProfile(request.user.id, input);
    if (result.session) this.setSessionCookies(response, result.session);
    return { user: result.user };
  }

  @Get('users')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List accounts for administrator management' })
  listUsers(@Query() query: UserListQueryDto) {
    return this.authService.listUsers(query);
  }

  @Patch('users/:userId')
  @UseGuards(JwtAuthGuard, RolesGuard, AuthCsrfGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Change a user role or active status' })
  updateManagedUser(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() input: UpdateManagedUserDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.authService.updateManagedUser(userId, input, request.user.id);
  }

  private setSessionCookies(
    response: Response,
    session: AuthSession,
  ): void {
    const secure = this.config.getOrThrow<boolean>('COOKIE_SECURE');
    response.cookie('access_token', session.accessToken, {
      httpOnly: true,
      secure,
      sameSite: 'strict',
      maxAge: session.accessTokenMaxAge,
      path: '/',
    });
    response.cookie('refresh_token', session.refreshToken, {
      httpOnly: true,
      secure,
      sameSite: 'strict',
      maxAge: session.refreshTokenMaxAge,
      path: '/api/auth',
    });
  }

  private clearSessionCookies(response: Response): void {
    const secure = this.config.getOrThrow<boolean>('COOKIE_SECURE');
    response.clearCookie('access_token', { httpOnly: true, secure, sameSite: 'strict', path: '/' });
    response.clearCookie('refresh_token', {
      httpOnly: true,
      secure,
      sameSite: 'strict',
      path: '/api/auth',
    });
  }
}
