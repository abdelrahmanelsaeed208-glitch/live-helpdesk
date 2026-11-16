import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../../../database/prisma.service';
import { JwtPassportStrategy } from './jwt.strategy';

describe('JwtPassportStrategy', () => {
  const user = {
    id: 'user-id',
    name: 'Alex Doe',
    email: 'alex@example.com',
    passwordHash: 'stored-hash',
    role: UserRole.ADMIN,
    isActive: true,
    createdAt: new Date('2026-11-01T10:00:00.000Z'),
    updatedAt: new Date('2026-11-01T10:00:00.000Z'),
  };
  let strategy: JwtPassportStrategy;
  let findUnique: jest.Mock;

  beforeEach(async () => {
    findUnique = jest.fn().mockResolvedValue(user);
    const moduleRef = await Test.createTestingModule({
      providers: [
        JwtPassportStrategy,
        { provide: ConfigService, useValue: { getOrThrow: jest.fn().mockReturnValue('secret') } },
        { provide: PrismaService, useValue: { user: { findUnique } } },
      ],
    }).compile();
    strategy = moduleRef.get(JwtPassportStrategy);
  });

  it('returns the current database role instead of trusting the token role', async () => {
    await expect(strategy.validate({ sub: user.id })).resolves.toMatchObject({
      id: user.id,
      role: UserRole.ADMIN,
    });
    expect(findUnique).toHaveBeenCalledWith({ where: { id: user.id } });
  });

  it('rejects users deactivated after their access token was issued', async () => {
    findUnique.mockResolvedValue({ ...user, isActive: false });
    await expect(strategy.validate({ sub: user.id })).rejects.toThrow('Unauthorized');
  });
});
