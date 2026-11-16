import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { RolesGuard } from './roles.guard';
import { REQUIRED_ROLES } from './roles.decorator';

describe('RolesGuard', () => {
  const reflector = {
    getAllAndOverride: jest.fn(),
  } as unknown as Reflector;
  const guard = new RolesGuard(reflector);

  function contextFor(role?: UserRole): ExecutionContext {
    const request = role ? { user: { role } } : {};
    return {
      getHandler: jest.fn(),
      getClass: jest.fn(),
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
  }

  beforeEach(() => jest.clearAllMocks());

  it('allows routes without role metadata', () => {
    reflector.getAllAndOverride = jest.fn().mockReturnValue(undefined);
    expect(guard.canActivate(contextFor())).toBe(true);
  });

  it('allows users whose role is explicitly required', () => {
    reflector.getAllAndOverride = jest.fn().mockReturnValue([UserRole.ADMIN]);
    expect(guard.canActivate(contextFor(UserRole.ADMIN))).toBe(true);
    expect(reflector.getAllAndOverride).toHaveBeenCalledWith(
      REQUIRED_ROLES,
      expect.any(Array),
    );
  });

  it('denies users without a required role', () => {
    reflector.getAllAndOverride = jest.fn().mockReturnValue([UserRole.AGENT]);
    expect(guard.canActivate(contextFor(UserRole.CUSTOMER))).toBe(false);
  });
});
