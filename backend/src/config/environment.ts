import { parseCorsOrigins } from './cors-origins';

export interface AppEnvironment extends Record<string, unknown> {
  PORT: number;
  NODE_ENV: 'development' | 'test' | 'production';
  DATABASE_URL: string;
  RABBITMQ_URL: string;
  JWT_SECRET: string;
  JWT_EXPIRES_IN: string;
  JWT_REFRESH_EXPIRES_IN: string;
  BCRYPT_SALT_ROUNDS: number;
  CORS_ORIGIN: string;
  COOKIE_SECURE: boolean;\n  NEON_AUTH_BASE_URL?: string;\n  NEON_AUTH_JWKS_URL?: string;
  POSTGRES_USER?: string;
  POSTGRES_PASSWORD?: string;
  POSTGRES_DB?: string;
  SEED_ADMIN_NAME?: string;
  SEED_ADMIN_EMAIL?: string;
  SEED_ADMIN_PASSWORD?: string;
}

function requiredString(config: Record<string, unknown>, key: string): string {
  const value = config[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value.trim();
}

function optionalString(config: Record<string, unknown>, key: string): string | undefined {
  const value = config[key];
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Environment variable ${key} must be a non-empty string.`);
  }
  return value.trim();
}

function integerValue(value: string, key: string, min: number, max: number): number {
  if (!/^\d+$/.test(value)) {
    throw new Error(`Environment variable ${key} must be an integer between ${min} and ${max}.`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`Environment variable ${key} must be an integer between ${min} and ${max}.`);
  }
  return parsed;
}

function validateUrl(value: string, key: string, protocols: string[]): void {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`Environment variable ${key} must be a valid URL.`);
  }
  if (!protocols.includes(url.protocol)) {
    throw new Error(`Environment variable ${key} must use ${protocols.join(' or ')}.`);
  }
}

function validateDatabaseUrl(value: string): void {
  validateUrl(value, 'DATABASE_URL', ['postgres:', 'postgresql:']);
  const url = new URL(value);
  if (!url.hostname || url.pathname === '/' || url.pathname.length < 2) {
    throw new Error('Environment variable DATABASE_URL must include a host and database name.');
  }
}

function validateOrigin(value: string, key: string): void {
  validateUrl(value, key, ['http:', 'https:']);
  const url = new URL(value);
  if (url.origin !== value) {
    throw new Error(`Environment variable ${key} must be an origin without a path, query, or credentials.`);
  }
}

function durationValue(value: string, key: string, example: string): string {
  const match = /^([1-9]\d*)([smhd])$/.exec(value);
  if (!match) {
    throw new Error(`Environment variable ${key} must be a positive duration such as ${example}.`);
  }
  const multiplier =
    match[2] === 's' ? 1000 : match[2] === 'm' ? 60_000 : match[2] === 'h' ? 3_600_000 : 86_400_000;
  if (!Number.isSafeInteger(Number(match[1]) * multiplier)) {
    throw new Error(`Environment variable ${key} is too large.`);
  }
  return value;
}

function booleanValue(value: unknown, key: string, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (String(value).toLowerCase() === 'true') return true;
  if (String(value).toLowerCase() === 'false') return false;
  throw new Error(`Environment variable ${key} must be true or false.`);
}

export function validateEnvironment(config: Record<string, unknown> = process.env): AppEnvironment {
  const nodeEnv = String(config.NODE_ENV ?? 'development');
  if (!['development', 'test', 'production'].includes(nodeEnv)) {
    throw new Error('Environment variable NODE_ENV must be development, test, or production.');
  }

  const port = integerValue(String(config.PORT ?? '3000'), 'PORT', 1, 65535);
  const databaseUrl = requiredString(config, 'DATABASE_URL');
  validateDatabaseUrl(databaseUrl);
  const rabbitMqUrl = requiredString(config, 'RABBITMQ_URL');
  validateUrl(rabbitMqUrl, 'RABBITMQ_URL', ['amqp:', 'amqps:']);
  const rabbitUrl = new URL(rabbitMqUrl);
  if (!rabbitUrl.hostname || (nodeEnv === 'production' && (!rabbitUrl.username || !rabbitUrl.password))) {
    throw new Error('RABBITMQ_URL must include a host and production credentials.');
  }
  const jwtSecret = requiredString(config, 'JWT_SECRET');
  if (jwtSecret.length < 32) {
    throw new Error('Environment variable JWT_SECRET must contain at least 32 characters.');
  }

  const jwtExpiresIn = durationValue(String(config.JWT_EXPIRES_IN ?? '1h'), 'JWT_EXPIRES_IN', '15m or 1h');
  const jwtRefreshExpiresIn = durationValue(
    String(config.JWT_REFRESH_EXPIRES_IN ?? '7d'),
    'JWT_REFRESH_EXPIRES_IN',
    '7d or 30d',
  );

  const bcryptSaltRounds = integerValue(
    String(config.BCRYPT_SALT_ROUNDS ?? '12'),
    'BCRYPT_SALT_ROUNDS',
    10,
    15,
  );
  const corsOrigin = String(config.CORS_ORIGIN ?? 'http://localhost:5173');
  const corsOrigins = parseCorsOrigins(corsOrigin);
  if (corsOrigins.length === 0 || corsOrigins.some((origin) => origin === '')) {
    throw new Error('Environment variable CORS_ORIGIN must contain one or more valid origins.');
  }
  corsOrigins.forEach((origin) => validateOrigin(origin, 'CORS_ORIGIN'));

  const neonAuthBaseUrl = optionalString(config, 'NEON_AUTH_BASE_URL');\n  const neonAuthJwksUrl = optionalString(config, 'NEON_AUTH_JWKS_URL');\n  if (Boolean(neonAuthBaseUrl) !== Boolean(neonAuthJwksUrl)) {\n    throw new Error('Set NEON_AUTH_BASE_URL and NEON_AUTH_JWKS_URL together.');\n  }\n  if (neonAuthBaseUrl) {\n    validateUrl(neonAuthBaseUrl, 'NEON_AUTH_BASE_URL', ['https:']);\n    validateUrl(neonAuthJwksUrl!, 'NEON_AUTH_JWKS_URL', ['https:']);\n    if (new URL(neonAuthJwksUrl!).origin !== new URL(neonAuthBaseUrl).origin) {\n      throw new Error('NEON_AUTH_JWKS_URL must use the same origin as NEON_AUTH_BASE_URL.');\n    }\n  }\n\n  const cookieSecure = booleanValue(config.COOKIE_SECURE, 'COOKIE_SECURE', nodeEnv === 'production');
  if (nodeEnv === 'production' && !cookieSecure) {
    throw new Error('Environment variable COOKIE_SECURE must be true in production.');
  }

  const postgresUser = optionalString(config, 'POSTGRES_USER');
  const postgresPassword = optionalString(config, 'POSTGRES_PASSWORD');
  const postgresDb = optionalString(config, 'POSTGRES_DB');
  const postgresSettings = [postgresUser, postgresPassword, postgresDb];
  if (postgresSettings.some(Boolean) && postgresSettings.some((value) => value === undefined)) {
    throw new Error('Set POSTGRES_USER, POSTGRES_PASSWORD, and POSTGRES_DB together.');
  }

  const seedAdminName = optionalString(config, 'SEED_ADMIN_NAME');
  const seedAdminEmail = optionalString(config, 'SEED_ADMIN_EMAIL');
  const seedAdminPassword = optionalString(config, 'SEED_ADMIN_PASSWORD');
  const seedAdminSettings = [seedAdminName, seedAdminEmail, seedAdminPassword];
  if (seedAdminSettings.some(Boolean) && seedAdminSettings.some((value) => value === undefined)) {
    throw new Error('Set SEED_ADMIN_NAME, SEED_ADMIN_EMAIL, and SEED_ADMIN_PASSWORD together.');
  }
  if (seedAdminEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(seedAdminEmail)) {
    throw new Error('Environment variable SEED_ADMIN_EMAIL must be a valid email address.');
  }
  if (seedAdminPassword && seedAdminPassword.length < 12) {
    throw new Error('Environment variable SEED_ADMIN_PASSWORD must contain at least 12 characters.');
  }

  return {
    ...config,
    PORT: port,
    NODE_ENV: nodeEnv as AppEnvironment['NODE_ENV'],
    DATABASE_URL: databaseUrl,
    RABBITMQ_URL: rabbitMqUrl,
    JWT_SECRET: jwtSecret,
    JWT_EXPIRES_IN: jwtExpiresIn,
    JWT_REFRESH_EXPIRES_IN: jwtRefreshExpiresIn,
    BCRYPT_SALT_ROUNDS: bcryptSaltRounds,
    CORS_ORIGIN: corsOrigin,
    COOKIE_SECURE: cookieSecure,\n    NEON_AUTH_BASE_URL: neonAuthBaseUrl,\n    NEON_AUTH_JWKS_URL: neonAuthJwksUrl,
    POSTGRES_USER: postgresUser,
    POSTGRES_PASSWORD: postgresPassword,
    POSTGRES_DB: postgresDb,
    SEED_ADMIN_NAME: seedAdminName,
    SEED_ADMIN_EMAIL: seedAdminEmail,
    SEED_ADMIN_PASSWORD: seedAdminPassword,
  };
}
