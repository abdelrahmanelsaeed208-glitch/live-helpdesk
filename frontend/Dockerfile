FROM node:22-bookworm-slim

WORKDIR /app/frontend

COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --include=optional --no-audit --no-fund

COPY frontend/ ./

# The frontend container is published by Compose and proxies API/WebSocket requests to the backend.
EXPOSE 5173

CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]
