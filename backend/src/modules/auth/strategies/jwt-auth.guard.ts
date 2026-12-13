import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../../../database/prisma.service';
import type { AuthenticatedUser } from '../dto/auth.dto';
import { NeonTokenVerifier } from './neon-token-verifier';

type AuthRequest = {
  cookies?: Record<string, string>;
  headers: { authorization?: string };
  user?: AuthenticatedUser;
};

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly neonTokens: NeonTokenVerifier,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const authorization = request.headers.authorization;
    const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1] ?? request.cookies?.access_token;
    if (!token) throw new UnauthorizedException();

    let userId: string;
    try {
      const payload = await this.jwt.verifyAsync<{ sub?: string }>(token);
      if (!payload.sub) throw new Error('Missing subject');
      userId = payload.sub;
    } catch {
      const claims = await this.neonTokens.verify(token);
      const user = await this.prisma.user.findFirst({
        where: { neonAuthUserId: claims.sub, isActive: true },
        select: { id: true },
      });
      if (!user) throw new UnauthorizedException('Neon identity is not linked to a helpdesk account.');
      userId = user.id;
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.isActive) throw new UnauthorizedException();
    request.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
    return true;
  }
}
