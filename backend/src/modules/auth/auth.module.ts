import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ThrottlerModule } from '@nestjs/throttler';
import type { SignOptions } from 'jsonwebtoken';
import { PrismaModule } from '../../database/prisma.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { BcryptPasswordStrategy } from './strategies/bcrypt-password.strategy';
import { AuthCsrfGuard } from './strategies/auth-csrf.guard';
import { JwtAuthGuard } from './strategies/jwt-auth.guard';
import { JwtPassportStrategy } from './strategies/jwt.strategy';
import { RolesGuard } from './strategies/roles.guard';
import { NeonTokenVerifier } from './strategies/neon-token-verifier';

@Module({
	imports: [
		PrismaModule,
		PassportModule,
		ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10 }]),
		JwtModule.registerAsync({
			inject: [ConfigService],
			useFactory: (config: ConfigService) => ({
				secret: config.getOrThrow<string>('JWT_SECRET'),
				signOptions: { expiresIn: config.get<string>('JWT_EXPIRES_IN', '1h') as SignOptions['expiresIn'] },
			}),
		}),
	],
	controllers: [AuthController],
	providers: [AuthService, AuthCsrfGuard, BcryptPasswordStrategy, JwtPassportStrategy, JwtAuthGuard, RolesGuard, NeonTokenVerifier],
	exports: [AuthCsrfGuard, JwtAuthGuard, JwtModule, RolesGuard, NeonTokenVerifier],
})
export class AuthModule {}