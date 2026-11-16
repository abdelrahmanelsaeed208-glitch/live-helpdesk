FROM node:22-bookworm-slim

WORKDIR /app/backend

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY backend/package.json backend/package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY backend/ ./

# Generate Prisma's native client inside Linux rather than reusing a Windows-generated client.
RUN npm run db:generate \
  && npm run build

EXPOSE 3000

# Apply non-destructive migrations and create the configured admin only if it is missing.
CMD ["sh", "-c", "npm run db:migrate:deploy && npm run db:ensure-admin && npm run start:prod"]
