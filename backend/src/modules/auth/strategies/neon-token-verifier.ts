import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createPublicKey, verify as verifySignature } from 'node:crypto';

interface NeonJwk extends JsonWebKey {
  kid: string;
  alg?: string;
  use?: string;
}

export interface NeonAuthClaims {
  sub: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  exp: number;
  nbf?: number;
  iss: string;
  aud: string | string[];
}

@Injectable()
export class NeonTokenVerifier {
  private cachedKeys: { keys: NeonJwk[]; expiresAt: number } | null = null;

  constructor(private readonly config: ConfigService) {}

  async verify(token: string): Promise<NeonAuthClaims> {
    try {
      const parts = token.split('.');
      if (parts.length !== 3) throw new Error('Malformed JWT');

      const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as {
        alg?: string;
        kid?: string;
      };
      if (header.alg !== 'EdDSA' || !header.kid) throw new Error('Unsupported JWT header');

      const baseUrl = this.config.getOrThrow<string>('NEON_AUTH_BASE_URL');
      const jwksUrl = this.config.getOrThrow<string>('NEON_AUTH_JWKS_URL');
      const origin = new URL(baseUrl).origin;
      const jwk = (await this.getKeys(jwksUrl)).find((key) => key.kid === header.kid);
      if (!jwk || jwk.alg && jwk.alg !== 'EdDSA' || jwk.use && jwk.use !== 'sig') {
        throw new Error('Signing key not found');
      }

      const publicKey = createPublicKey({ key: JSON.parse(JSON.stringify(jwk)), format: 'jwk' });
      const signingInput = Buffer.from(`${parts[0]}.${parts[1]}`);
      const signature = Buffer.from(parts[2], 'base64url');
      if (!verifySignature(null, signingInput, publicKey, signature)) {
        throw new Error('Invalid JWT signature');
      }

      const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as NeonAuthClaims;
      const now = Math.floor(Date.now() / 1000);
      const audienceMatches = Array.isArray(claims.aud)
        ? claims.aud.includes(origin)
        : claims.aud === origin;
      if (
        !claims.sub ||
        !claims.email ||
        claims.iss !== origin ||
        !audienceMatches ||
        !Number.isFinite(claims.exp) ||
        claims.exp <= now ||
        (claims.nbf !== undefined && claims.nbf > now)
      ) {
        throw new Error('Invalid JWT claims');
      }
      return claims;
    } catch {
      throw new UnauthorizedException('Invalid or expired Neon Auth token.');
    }
  }

  private async getKeys(jwksUrl: string): Promise<NeonJwk[]> {
    if (this.cachedKeys && this.cachedKeys.expiresAt > Date.now()) return this.cachedKeys.keys;
    const response = await fetch(jwksUrl, { headers: { accept: 'application/json' } });
    if (!response.ok) throw new Error('Unable to load Neon Auth signing keys');
    const body = await response.json() as { keys?: NeonJwk[] };
    if (!Array.isArray(body.keys) || body.keys.length === 0) throw new Error('Neon Auth JWKS is empty');
    this.cachedKeys = { keys: body.keys, expiresAt: Date.now() + 10 * 60 * 1000 };
    return body.keys;
  }
}
