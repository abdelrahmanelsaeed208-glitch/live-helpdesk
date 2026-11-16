import { validateEnvironment } from './environment';

const validConfig = {
  DATABASE_URL: 'postgresql://helpdesk:local-password@localhost:5432/live_helpdesk?schema=public',
  JWT_SECRET: 'test-secret-with-at-least-thirty-two-characters',
  RABBITMQ_URL: 'amqp://helpdesk:local-password@localhost:5672',
};

describe('validateEnvironment', () => {
  it('applies safe development defaults and parses numeric settings', () => {
    expect(validateEnvironment({ ...validConfig, PORT: '3100', BCRYPT_SALT_ROUNDS: '11' })).toMatchObject({
      PORT: 3100,
      NODE_ENV: 'development',
      JWT_EXPIRES_IN: '1h',
      JWT_REFRESH_EXPIRES_IN: '7d',
      BCRYPT_SALT_ROUNDS: 11,
      CORS_ORIGIN: 'http://localhost:5173',
      COOKIE_SECURE: false,
    });
  });

  it('requires a strong JWT secret', () => {
    expect(() => validateEnvironment({ ...validConfig, JWT_SECRET: 'too-short' })).toThrow(
      'JWT_SECRET must contain at least 32 characters',
    );
  });

  it('requires a valid RabbitMQ URL and production credentials', () => {
    expect(() => validateEnvironment({ ...validConfig, RABBITMQ_URL: 'http://localhost:5672' })).toThrow(
      'RABBITMQ_URL must use amqp: or amqps:',
    );
    expect(() =>
      validateEnvironment({
        ...validConfig,
        NODE_ENV: 'production',
        RABBITMQ_URL: 'amqps://rabbitmq.example.com',
      }),
    ).toThrow('RABBITMQ_URL must include a host and production credentials');
  });

  it('requires a PostgreSQL URL with a host and database name', () => {
    expect(() => validateEnvironment({ ...validConfig, DATABASE_URL: 'https://localhost/helpdesk' })).toThrow(
      'DATABASE_URL must use postgres: or postgresql:',
    );
    expect(() =>
      validateEnvironment({ ...validConfig, DATABASE_URL: 'postgresql://localhost' }),
    ).toThrow('DATABASE_URL must include a host and database name');
  });

  it('rejects invalid ports and bcrypt work factors', () => {
    expect(() => validateEnvironment({ ...validConfig, PORT: '65536' })).toThrow(
      'PORT must be an integer between 1 and 65535',
    );
    expect(() => validateEnvironment({ ...validConfig, BCRYPT_SALT_ROUNDS: '9' })).toThrow(
      'BCRYPT_SALT_ROUNDS must be an integer between 10 and 15',
    );
  });

  it('rejects malformed JWT durations and CORS origins', () => {
    expect(() => validateEnvironment({ ...validConfig, JWT_EXPIRES_IN: '0h' })).toThrow(
      'JWT_EXPIRES_IN must be a positive duration',
    );
    expect(() => validateEnvironment({ ...validConfig, CORS_ORIGIN: 'http://localhost:5173/app' })).toThrow(
      'CORS_ORIGIN must be an origin without a path',
    );
    expect(() => validateEnvironment({ ...validConfig, JWT_REFRESH_EXPIRES_IN: '0d' })).toThrow(
      'JWT_REFRESH_EXPIRES_IN must be a positive duration',
    );
    expect(() =>
      validateEnvironment({ ...validConfig, JWT_REFRESH_EXPIRES_IN: '999999999999999999999d' }),
    ).toThrow('JWT_REFRESH_EXPIRES_IN is too large');
  });

  it('accepts a comma-separated allowlist of browser origins', () => {
    expect(
      validateEnvironment({
        ...validConfig,
        CORS_ORIGIN: 'http://localhost:5173, http://127.0.0.1:5173',
      }).CORS_ORIGIN,
    ).toBe('http://localhost:5173, http://127.0.0.1:5173');
  });

  it('rejects empty entries in the CORS origin allowlist', () => {
    expect(() =>
      validateEnvironment({ ...validConfig, CORS_ORIGIN: 'http://localhost:5173,' }),
    ).toThrow('CORS_ORIGIN must contain one or more valid origins');
  });

  it('defaults secure cookies on in production', () => {
    expect(validateEnvironment({ ...validConfig, NODE_ENV: 'production' }).COOKIE_SECURE).toBe(true);
  });

  it('rejects insecure cookies in production', () => {
    expect(() =>
      validateEnvironment({ ...validConfig, NODE_ENV: 'production', COOKIE_SECURE: 'false' }),
    ).toThrow('COOKIE_SECURE must be true in production');
  });

  it('requires all PostgreSQL container settings when any are provided', () => {
    expect(() => validateEnvironment({ ...validConfig, POSTGRES_USER: 'helpdesk' })).toThrow(
      'Set POSTGRES_USER, POSTGRES_PASSWORD, and POSTGRES_DB together',
    );
  });

  it('requires complete seed credentials and a strong seed password', () => {
    expect(() =>
      validateEnvironment({
        ...validConfig,
        SEED_ADMIN_NAME: 'Helpdesk Admin',
        SEED_ADMIN_EMAIL: 'admin@example.com',
        SEED_ADMIN_PASSWORD: 'short',
      }),
    ).toThrow('SEED_ADMIN_PASSWORD must contain at least 12 characters');
  });

  it('requires all seed credentials when any seed setting is provided', () => {
    expect(() =>
      validateEnvironment({
        ...validConfig,
        SEED_ADMIN_NAME: 'Helpdesk Admin',
        SEED_ADMIN_EMAIL: 'admin@example.com',
      }),
    ).toThrow('Set SEED_ADMIN_NAME, SEED_ADMIN_EMAIL, and SEED_ADMIN_PASSWORD together');
  });
});
