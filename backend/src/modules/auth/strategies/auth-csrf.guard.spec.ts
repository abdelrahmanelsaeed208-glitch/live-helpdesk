import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthCsrfGuard } from './auth-csrf.guard';

describe('AuthCsrfGuard', () => {
  const allowedOrigins = ['http://localhost:5173', 'http://127.0.0.1:5173'];
  const config = {
    getOrThrow: jest.fn().mockReturnValue(allowedOrigins.join(',')),
  } as unknown as ConfigService;
  const guard = new AuthCsrfGuard(config);

  function contextFor(origin?: string): ExecutionContext {
    const request = { get: jest.fn().mockReturnValue(origin) };
    return {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
  }

  it.each(allowedOrigins)('accepts the configured browser origin %s', (origin) => {
    expect(guard.canActivate(contextFor(origin))).toBe(true);
  });

  it.each([undefined, 'https://attacker.example'])('rejects an untrusted origin: %s', (origin) => {
    expect(() => guard.canActivate(contextFor(origin))).toThrow(ForbiddenException);
  });
});
