export function validateWorkerEnvironment(
  config: Record<string, unknown> = process.env,
): Record<string, unknown> {
  const databaseUrl = requiredString(config, 'DATABASE_URL');
  const database = parseUrl(databaseUrl, 'DATABASE_URL', ['postgres:', 'postgresql:']);
  if (!database.hostname || database.pathname === '/' || database.pathname.length < 2) {
    throw new Error('DATABASE_URL must include a host and database name.');
  }

  const rabbitMqUrl = requiredString(config, 'RABBITMQ_URL');
  const rabbitMq = parseUrl(rabbitMqUrl, 'RABBITMQ_URL', ['amqp:', 'amqps:']);
  if (!rabbitMq.hostname) {
    throw new Error('RABBITMQ_URL must include a host.');
  }

  if (String(config.NODE_ENV ?? 'production') === 'production' && (!rabbitMq.username || !rabbitMq.password)) {
    throw new Error('RABBITMQ_URL must include production credentials.');
  }

  return { ...config, DATABASE_URL: databaseUrl, RABBITMQ_URL: rabbitMqUrl };
}

function requiredString(config: Record<string, unknown>, key: string): string {
  const value = config[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value.trim();
}

function parseUrl(value: string, key: string, protocols: string[]): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`Environment variable ${key} must be a valid URL.`);
  }
  if (!protocols.includes(url.protocol)) {
    throw new Error(`Environment variable ${key} must use ${protocols.join(' or ')}.`);
  }
  return url;
}
