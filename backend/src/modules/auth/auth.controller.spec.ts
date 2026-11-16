import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { UserRole } from '@prisma/client';
import type { Request, Response } from 'express';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import type { AuthSession } from './dto/auth.dto';

describe('AuthController', () => {
  const user = {
    id: 'user-id',
    name: 'Alex Doe',
    email: 'alex@example.com',
    role: UserRole.CUSTOMER,
    createdAt: new Date('2026-11-01T10:00:00.000Z'),
    updatedAt: new Date('2026-11-01T10:00:00.000Z'),
  };
  const session: AuthSession = {
    accessToken: 'access-cookie-value',
    refreshToken: 'refresh-cookie-value',
    accessTokenMaxAge: 60_000,
    refreshTokenMaxAge: 604_800_000,
    user,
  };
  let controller: AuthController;
  let authService: {
    register: jest.Mock;
    login: jest.Mock;
    refresh: jest.Mock;
    logout: jest.Mock;
    updateProfile: jest.Mock;
    listUsers: jest.Mock;
    updateManagedUser: jest.Mock;
  };

  beforeEach(async () => {
    authService = {
      register: jest.fn().mockResolvedValue(session),
      login: jest.fn().mockResolvedValue(session),
      refresh: jest.fn().mockResolvedValue(session),
      logout: jest.fn().mockResolvedValue(undefined),
      updateProfile: jest.fn().mockResolvedValue({ user, session }),
      listUsers: jest.fn().mockResolvedValue({ items: [], page: 1, limit: 20, total: 0, totalPages: 0, hasMore: false }),
      updateManagedUser: jest.fn().mockResolvedValue({ ...user, isActive: true }),
    };
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10 }])],
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: authService },
        { provide: ConfigService, useValue: { getOrThrow: jest.fn().mockReturnValue(false) } },
      ],
    }).compile();
    controller = moduleRef.get(AuthController);
  });

  it('sets HttpOnly session cookies and keeps tokens out of the response body', async () => {
    const response = { cookie: jest.fn() };
    const result = await controller.login(
      { email: user.email, password: 'strong-password' },
      response as unknown as Response,
    );

    expect(result).toEqual({ user });
    expect(response.cookie).toHaveBeenNthCalledWith(
      1,
      'access_token',
      session.accessToken,
      expect.objectContaining({ httpOnly: true, sameSite: 'strict', path: '/' }),
    );
    expect(response.cookie).toHaveBeenNthCalledWith(
      2,
      'refresh_token',
      session.refreshToken,
      expect.objectContaining({ httpOnly: true, sameSite: 'strict', path: '/api/auth' }),
    );
  });

  it('rotates a cookie refresh token and revokes it on logout', async () => {
    const response = { cookie: jest.fn(), clearCookie: jest.fn() };
    await controller.refresh(
      { cookies: { refresh_token: 'presented-token' } } as unknown as Request,
      response as unknown as Response,
    );
    expect(authService.refresh).toHaveBeenCalledWith('presented-token');

    await controller.logout(
      { cookies: { refresh_token: 'presented-token' } } as unknown as Request,
      response as unknown as Response,
    );
    expect(authService.logout).toHaveBeenCalledWith('presented-token');
    expect(response.clearCookie).toHaveBeenCalledWith(
      'refresh_token',
      expect.objectContaining({ path: '/api/auth' }),
    );
  });

  it('updates profile credentials and rotates HttpOnly cookies', async () => {
    const response = { cookie: jest.fn() };
    const result = await controller.updateProfile(
      { currentPassword: 'strong-password', email: 'new@example.com' },
      { user } as Request & { user: typeof user },
      response as unknown as Response,
    );

    expect(authService.updateProfile).toHaveBeenCalledWith(user.id, {
      currentPassword: 'strong-password',
      email: 'new@example.com',
    });
    expect(result).toEqual({ user });
    expect(response.cookie).toHaveBeenCalledTimes(2);
  });
});
