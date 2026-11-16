import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { BadRequestException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { AuthService } from './auth.service';
import { BcryptPasswordStrategy } from './strategies/bcrypt-password.strategy';

describe('AuthService', () => {
  const now = new Date('2026-11-01T10:00:00.000Z');
  const customer = {
    id: 'user-id',
    name: 'Alex Doe',
    email: 'alex@example.com',
    passwordHash: 'stored-hash',
    role: UserRole.CUSTOMER,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
  let passwordStrategy: { hash: jest.Mock; compare: jest.Mock };
  let service: AuthService;
  let prisma: {
    user: {
      create: jest.Mock;
      findUnique: jest.Mock;
      findMany: jest.Mock;
      count: jest.Mock;
    };
    refreshToken: { create: jest.Mock; findUnique: jest.Mock; updateMany: jest.Mock };
    $transaction: jest.Mock;
  };
  let transaction: {
    user: {
      create: jest.Mock;
      update: jest.Mock;
      findUnique: jest.Mock;
      count: jest.Mock;
    };
    refreshToken: { create: jest.Mock; findUnique: jest.Mock; updateMany: jest.Mock };
  };

  beforeEach(async () => {
    transaction = {
      user: {
        create: jest.fn().mockResolvedValue(customer),
        update: jest.fn().mockResolvedValue(customer),
        findUnique: jest.fn().mockResolvedValue(customer),
        count: jest.fn().mockResolvedValue(1),
      },
      refreshToken: {
        create: jest.fn().mockResolvedValue({}),
        findUnique: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    prisma = {
      user: {
        create: transaction.user.create,
        findUnique: jest.fn().mockResolvedValue(customer),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
      refreshToken: {
        create: transaction.refreshToken.create,
        findUnique: transaction.refreshToken.findUnique,
        updateMany: transaction.refreshToken.updateMany,
      },
      $transaction: jest.fn((operation: unknown) => {
        if (Array.isArray(operation)) return Promise.all(operation);
        if (typeof operation === 'function') {
          return (operation as (tx: typeof transaction) => Promise<unknown>)(transaction);
        }
        throw new Error('Unsupported transaction operation.');
      }),
    };
    passwordStrategy = {
      hash: jest.fn().mockResolvedValue('new-password-hash'),
      compare: jest.fn().mockResolvedValue(true),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        { provide: BcryptPasswordStrategy, useValue: passwordStrategy },
        { provide: JwtService, useValue: { signAsync: jest.fn().mockResolvedValue('signed-access-token') } },
        {
          provide: ConfigService,
          useValue: {
            getOrThrow: jest.fn((key: string) => (key === 'JWT_EXPIRES_IN' ? '1h' : '7d')),
          },
        },
      ],
    }).compile();
    service = moduleRef.get(AuthService);
  });

  it('registers new accounts as customers and stores only a refresh-token hash', async () => {
    const session = await service.register({
      name: '  Alex Doe ',
      email: ' Alex@Example.com ',
      password: 'strong-password',
    });

    expect(transaction.user.create).toHaveBeenCalledWith({
      data: {
        name: 'Alex Doe',
        email: 'alex@example.com',
        passwordHash: 'new-password-hash',
        role: UserRole.CUSTOMER,
      },
    });
    const storedToken = transaction.refreshToken.create.mock.calls[0][0].data.tokenHash as string;
    expect(storedToken).not.toBe(session.refreshToken);
    expect(storedToken).toMatch(/^[a-f0-9]{64}$/);
    expect(session.user).not.toHaveProperty('passwordHash');
  });

  it('rejects inactive users at login', async () => {
    prisma.user.findUnique.mockResolvedValue({ ...customer, isActive: false });

    await expect(service.login({ email: customer.email, password: 'strong-password' })).rejects.toThrow(
      'Invalid email or password.',
    );
    expect(transaction.refreshToken.create).not.toHaveBeenCalled();
  });

  it('rotates a valid refresh token in the same family', async () => {
    transaction.refreshToken.findUnique.mockResolvedValue({
      id: 'refresh-id',
      userId: customer.id,
      tokenHash: 'stored-token-hash',
      familyId: 'token-family',
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      createdAt: now,
      user: customer,
    });

    const session = await service.refresh('presented-refresh-token');

    expect(session.accessToken).toBe('signed-access-token');
    expect(transaction.refreshToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: 'refresh-id' }) }),
    );
    expect(transaction.refreshToken.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: customer.id, familyId: 'token-family' }),
    });
  });

  it('revokes an entire token family when a revoked token is reused', async () => {
    transaction.refreshToken.findUnique.mockResolvedValue({
      id: 'refresh-id',
      userId: customer.id,
      tokenHash: 'stored-token-hash',
      familyId: 'compromised-family',
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: now,
      createdAt: now,
      user: customer,
    });

    await expect(service.refresh('replayed-refresh-token')).rejects.toThrow(
      'Refresh token is missing or invalid.',
    );
    expect(transaction.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { familyId: 'compromised-family', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('revokes the stored refresh token on logout', async () => {
    await service.logout('refresh-token-to-revoke');

    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/), revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('requires the current password and issues a new session when profile credentials change', async () => {
    transaction.user.update.mockResolvedValue({ ...customer, email: 'new@example.com', passwordHash: 'new-password-hash' });
    const updated = await service.updateProfile('user-id', {
      email: ' New@Example.com ',
      currentPassword: 'strong-password',
      newPassword: 'new-strong-password',
    });

    expect(transaction.user.update).toHaveBeenCalledWith({
      where: { id: 'user-id' },
      data: { email: 'new@example.com', passwordHash: 'new-password-hash' },
    });
    expect(transaction.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-id', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(updated.user.email).toBe('new@example.com');
    expect(updated.session?.accessToken).toBe('signed-access-token');
  });

  it('does not update a profile when the current password is incorrect', async () => {
    passwordStrategy.compare.mockResolvedValue(false);

    await expect(service.updateProfile('user-id', {
      name: 'Updated Name',
      currentPassword: 'incorrect-password',
    })).rejects.toThrow(BadRequestException);
    expect(transaction.user.update).not.toHaveBeenCalled();
  });

  it('prevents demoting the last active administrator', async () => {
    transaction.user.findUnique.mockResolvedValue({ ...customer, role: UserRole.ADMIN });
    transaction.user.count.mockResolvedValue(0);

    await expect(service.updateManagedUser('admin-id', { role: UserRole.AGENT }, 'other-admin'))
      .rejects.toThrow('The last active administrator cannot be demoted or disabled.');
    expect(transaction.user.update).not.toHaveBeenCalled();
  });

  it('does not allow an administrator to remove their own administrator access', async () => {
    transaction.user.findUnique.mockResolvedValue({ ...customer, role: UserRole.ADMIN });

    await expect(service.updateManagedUser('user-id', { isActive: false }, 'user-id'))
      .rejects.toThrow('You cannot change your own administrator access.');
    expect(transaction.user.update).not.toHaveBeenCalled();
  });
});
