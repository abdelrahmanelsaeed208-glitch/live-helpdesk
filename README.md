# Live Helpdesk

Monorepo containing the NestJS API, PostgreSQL/Prisma database setup, and React web app.

## Run the complete application in Docker

The Docker Compose stack runs PostgreSQL, RabbitMQ, the NestJS API, and the React frontend in containers. Node.js and npm are not required on Windows to run the application.

For the first run, install Docker Desktop with its Linux container engine, open Docker Desktop, then open PowerShell or the VS Code terminal in the project root:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
notepad .env
```

Set private values for `JWT_SECRET` and `SEED_ADMIN_PASSWORD`, then save and close Notepad. The local RabbitMQ password is configured by `RABBITMQ_DEFAULT_PASS` and must match the password in `RABBITMQ_URL`. Keep `.env` private.

Run these commands from the project root, one at a time:

```powershell
docker compose config --quiet
docker compose up -d --build --wait
docker compose ps
```

The first build may take several minutes while Docker downloads base images and installs packages. The backend container generates Prisma Client for Linux, applies existing migrations without resetting data, and creates the configured administrator only if that account is missing. Starting again does not change an existing administrator password. For subsequent starts, run:

```powershell
docker compose up -d --wait
docker compose ps
```

Open the services:

- Website: `http://localhost:5173`
- The local frontend also accepts `http://127.0.0.1:5173`; use either address consistently when signing in.
- API health: `http://localhost:3000/api/health`
- Swagger: `http://localhost:3000/api/docs`
- RabbitMQ management: `http://localhost:15673` (use `RABBITMQ_DEFAULT_USER` and `RABBITMQ_DEFAULT_PASS` from `.env`)

The API and frontend ports are published only on this computer's loopback interface. PostgreSQL uses `127.0.0.1:5433`; RabbitMQ AMQP uses `127.0.0.1:5673`.

### Start with the PowerShell helper

From the project root, the same full Docker stack can be started using:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ".\start-helpdesk.ps1"
```

### Useful Docker commands

```powershell
docker compose ps
docker compose logs -f backend
docker compose logs -f frontend
docker compose logs -f rabbitmq
docker compose logs -f db
docker compose exec rabbitmq rabbitmq-diagnostics -q ping
docker compose exec rabbitmq rabbitmqctl list_queues name messages consumers
docker compose restart backend
docker compose stop
docker compose start
docker compose down
```

`docker compose stop` stops the app but keeps containers and data. `docker compose start` starts the existing containers again. `docker compose down` removes the containers and network but preserves named database and RabbitMQ volumes. To rebuild after changing application source or Dockerfiles, run:

```powershell
docker compose up -d --build --wait
```

`docker compose down -v` deletes PostgreSQL and RabbitMQ data; do not use it unless you intentionally want to erase that data. If Windows already has the local backend or frontend running, stop those development terminals before starting the Docker stack because both use ports `3000` and `5173`.

For an existing RabbitMQ data volume, changing `RABBITMQ_DEFAULT_PASS` alone does not update the stored broker account. Update both `RABBITMQ_DEFAULT_PASS` and the password in `RABBITMQ_URL` in `.env`, then run `docker compose exec rabbitmq rabbitmqctl change_password helpdesk "<new-password>"` and `docker compose up -d --force-recreate rabbitmq backend`. The named RabbitMQ volume is preserved.

## Workspace Commands

- `.\start-helpdesk.ps1` starts the complete Docker Compose stack.
- `npm run start:dev --prefix backend` starts NestJS separately.
- `npm run dev --prefix frontend` starts Vite separately.
- `npm run build --prefix backend` and `npm run build --prefix frontend` build each app.
- `npm run lint --prefix backend` and `npm run lint --prefix frontend` check each app.
- `npm test --prefix backend -- --runInBand` runs backend Jest unit tests.
- `npm run test:e2e --prefix backend` runs backend Supertest integration tests.
- `npm run test:cov --prefix backend` runs tests with coverage.
- `npm run db:ensure-admin --prefix backend` creates the configured admin only if missing and never resets an existing account.
- `npm run db:seed --prefix backend` intentionally creates or updates the admin specified in the project-root `.env`.

The backend and frontend are independent npm packages with their own manifests and lockfiles; there is no root npm workspace.

## Structure

```text
backend/
	prisma/       Prisma schema, migrations, and seed
	src/          NestJS app, database provider, and feature modules
frontend/
	src/          React app, feature screens, Redux store, and API client
docker-compose.yml
```

The Socket.IO namespace is `/chat`. Initial events are `room:join` and `chat:message`.