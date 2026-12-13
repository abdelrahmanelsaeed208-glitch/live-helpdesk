import {
  ConflictException,
  ForbiddenException,
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma, User, UserRole } from '@prisma/client';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { BcryptPasswordStrategy } from './strategies/bcrypt-password.strategy';
import type {
  AuthenticatedUser,
  AuthSession,
  LoginDto,
  RegisterDto,
  UpdateManagedUserDto,
  UpdateProfileDto,
  UserListQueryDto,
} from './dto/auth.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: BcryptPasswordStrategy,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async linkNeonIdentity(userId: string, claims: { sub: string; email: string; emailVerified: boolean }): Promise<AuthenticatedUser> {\n    if (!claims.emailVerified) throw new ForbiddenException('Verify your Neon Auth email before linking this account.');\n    const current = await this.prisma.user.findUnique({ where: { id: userId } });\n    if (!current || !current.isActive) throw new UnauthorizedException();\n    if (current.email.toLowerCase() !== claims.email.trim().toLowerCase()) {\n      throw new ForbiddenException('Neon Auth email must match your existing helpdesk account email.');\n    }\n    if (current.neonAuthUserId && current.neonAuthUserId !== claims.sub) {\n      throw new ConflictException('A different Neon Auth identity is already linked to this account.');\n    }\n    try {\n      const linked = await this.prisma.user.update({\n        where: { id: userId },\n        data: { neonAuthUserId: claims.sub },\n      });\n      return this.toAuthenticatedUser(linked);\n    } catch (error) {\n      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {\n        throw new ConflictException('This Neon Auth identity is already linked to another helpdesk account.');\n      }\n      throw error;\n    }\n  }\n\n  async register(input: RegisterDto): Promise<AuthSession> {
    const email = input.email.trim().toLowerCase();
    const passwordHash = await this.passwords.hash(input.password);
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const user = await transaction.user.create({
          data: {
            name: input.name.trim(),
            email,
            passwordHash,
            role: UserRole.CUSTOMER,
          },
        });
        return this.createSession(transaction, user);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const target = error.meta?.target;
        if (
          target === 'email' ||
          target === 'User_email_key' ||
          (Array.isArray(target) && target.includes('email'))
        ) {
          throw new ConflictException('This email is already registered.');
        }
      }
      throw error;
    }
  }

  async login(input: LoginDto): Promise<AuthSession> {
    const user = await this.prisma.user.findUnique({
      where: { email: input.email.trim().toLowerCase() },
    });
    if (!user || !user.isActive || !user.passwordHash || !(await this.passwords.compare(input.password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid email or password.');
    }
    return this.createSession(this.prisma, user);
  }

  async refresh(rawToken: string | undefined): Promise<AuthSession> {
    if (!rawToken) throw new UnauthorizedException('Refresh token is missing or invalid.');

    const tokenHash = this.hashToken(rawToken);
    const now = new Date();
    // Rotate refresh tokens once; detected reuse revokes every still-active token in the family.
    const session = await this.prisma.$transaction(async (transaction) => {
      const current = await transaction.refreshToken.findUnique({
        where: { tokenHash },
        include: { user: true },
      });
      if (!current) return null;

      if (current.revokedAt || current.expiresAt <= now || !current.user.isActive) {
        await transaction.refreshToken.updateMany({
          where: { familyId: current.familyId, revokedAt: null },
          data: { revokedAt: now },
        });
        return null;
      }

      const revoked = await transaction.refreshToken.updateMany({
        where: { id: current.id, revokedAt: null, expiresAt: { gt: now } },
        data: { revokedAt: now },
      });
      if (revoked.count !== 1) {
        await transaction.refreshToken.updateMany({
          where: { familyId: current.familyId, revokedAt: null },
          data: { revokedAt: now },
        });
        return null;
      }

      return this.createSession(transaction, current.user, current.familyId);
    });

    if (!session) throw new UnauthorizedException('Refresh token is missing or invalid.');
    return session;
  }

  async logout(rawToken: string | undefined): Promise<void> {
    if (!rawToken) return;
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: this.hashToken(rawToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async updateProfile(
    userId: string,
    input: UpdateProfileDto,
  ): Promise<{ user: AuthenticatedUser; session: AuthSession | null }> {
    const current = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!current) throw new NotFoundException('Account not found.');
    if (!current.passwordHash || !(await this.passwords.compare(input.currentPassword, current.passwordHash))) {
      throw new BadRequestException('Current password is incorrect.');
    }

    const name = input.name?.trim();
    const email = input.email?.trim().toLowerCase();
    if (name !== undefined && name.length < 2) throw new ConflictException('Name must contain at least 2 characters.');
    const nameChanged = name !== undefined && name !== current.name;
    const emailChanged = email !== undefined && email !== current.email;
    const credentialsChanged = emailChanged || input.newPassword !== undefined;
    if (!nameChanged && !emailChanged && input.newPassword === undefined) {
      throw new ConflictException('Provide at least one account change.');
    }

    try {
      return await this.prisma.$transaction(async (transaction) => {
        const updated = await transaction.user.update({
          where: { id: userId },
          data: {
            ...(nameChanged ? { name } : {}),
            ...(emailChanged ? { email } : {}),
            ...(input.newPassword !== undefined
              ? { passwordHash: await this.passwords.hash(input.newPassword) }
              : {}),
          },
        });

        if (!credentialsChanged) return { user: this.toAuthenticatedUser(updated), session: null };

        await transaction.refreshToken.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        const session = await this.createSession(transaction, updated);
        return { user: session.user, session };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('This email is already registered.');
      }
      throw error;
    }
  }

  async listUsers(query: UserListQueryDto) {
    const search = query.search?.trim();
    const where: Prisma.UserWhereInput = {
      ...(query.role ? { role: query.role } : {}),
      ...(query.isActive !== undefined ? { isActive: query.isActive === 'true' } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { email: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      items,
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
      hasMore: query.page * query.limit < total,
    };
  }

  async updateManagedUser(userId: string, input: UpdateManagedUserDto, actorId: string) {
    if (input.role === undefined && input.isActive === undefined) {
      throw new ConflictException('Provide a role or account status change.');
    }

    try {
      return await this.prisma.$transaction(
        async (transaction) => {
        const target = await transaction.user.findUnique({ where: { id: userId } });
        if (!target) throw new NotFoundException('Account not found.');
        if (target.id === actorId && (input.role !== undefined || input.isActive === false)) {
          throw new ForbiddenException('You cannot change your own administrator access.');
        }

        const nextRole = input.role ?? target.role;
        const nextActive = input.isActive ?? target.isActive;
        if (
          target.role === UserRole.ADMIN &&
          target.isActive &&
          (nextRole !== UserRole.ADMIN || !nextActive)
        ) {
          const otherActiveAdmins = await transaction.user.count({
            where: { id: { not: userId }, role: UserRole.ADMIN, isActive: true },
          });
          if (otherActiveAdmins === 0) {
            throw new ConflictException('The last active administrator cannot be demoted or disabled.');
          }
        }

        const updated = await transaction.user.update({
          where: { id: userId },
          data: {
            ...(input.role !== undefined ? { role: input.role } : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          },
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            isActive: true,
            createdAt: true,
            updatedAt: true,
          },
        });

        if (!updated.isActive) {
          await transaction.refreshToken.updateMany({
            where: { userId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }
        return updated;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('Administrator access changed concurrently. Reload the user list and try again.');
      }
      throw error;
    }
  }

  private async createSession(
    transaction: Prisma.TransactionClient | PrismaService,
    user: User,
    familyId: string = randomUUID(),
  ): Promise<AuthSession> {
    const accessToken = await this.jwt.signAsync({
      sub: user.id,
      email: user.email,
      role: user.role,
    });
    const refreshToken = randomBytes(32).toString('base64url');
    const accessTokenMaxAge = this.durationMilliseconds(this.config.getOrThrow<string>('JWT_EXPIRES_IN'));
    const refreshTokenMaxAge = this.durationMilliseconds(
      this.config.getOrThrow<string>('JWT_REFRESH_EXPIRES_IN'),
    );

    await transaction.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: this.hashToken(refreshToken),
        familyId,
        expiresAt: new Date(Date.now() + refreshTokenMaxAge),
      },
    });

    return {
      accessToken,
      refreshToken,
      accessTokenMaxAge,
      refreshTokenMaxAge,
      user: this.toAuthenticatedUser(user),
    };
  }

  private toAuthenticatedUser(user: User): AuthenticatedUser {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private durationMilliseconds(value: string): number {
    const match = /^([1-9]\d*)([smhd])$/.exec(value);
    if (!match) throw new Error('Configured token lifetime is invalid.');
    const unit = match[2];
    const multiplier = unit === 's' ? 1000 : unit === 'm' ? 60_000 : unit === 'h' ? 3_600_000 : 86_400_000;
    const milliseconds = Number(match[1]) * multiplier;
    if (!Number.isSafeInteger(milliseconds)) throw new Error('Configured token lifetime is too large.');
    return milliseconds;
  }
}
