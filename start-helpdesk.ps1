$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$envFile = Join-Path $projectRoot '.env'

if (-not (Test-Path $envFile)) {
  throw 'Project .env was not found. Create it from .env.example, then set the local credentials.'
}

$dockerCommand = Get-Command docker -ErrorAction SilentlyContinue
if ($dockerCommand) {
  $docker = $dockerCommand.Source
} else {
  $docker = Join-Path $env:ProgramFiles 'Docker\Docker\resources\bin\docker.exe'
}

if (-not (Test-Path $docker)) {
  throw 'Docker CLI was not found. Install Docker Desktop and make sure docker.exe is available.'
}

& $docker compose version
if ($LASTEXITCODE -ne 0) {
  throw 'Docker Compose is unavailable. Update Docker Desktop and try again.'
}

$previousErrorActionPreference = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
try {
  $engineInfo = & $docker info --format '{{.ServerVersion}}' 2>&1
  $engineExitCode = $LASTEXITCODE
} finally {
  $ErrorActionPreference = $previousErrorActionPreference
}
$engineVersion = ($engineInfo | Out-String).Trim()
if ($engineExitCode -ne 0 -or $engineVersion -notmatch '^\d') {
  throw 'Docker Desktop is installed, but its Linux container engine is unavailable. Start Docker Desktop and resolve its WSL 2/engine issue, then run this script again.'
}
Write-Host "Docker Engine: $engineVersion"

Push-Location $projectRoot
try {
  & $docker compose config --quiet
  if ($LASTEXITCODE -ne 0) {
    throw 'Docker Compose configuration is invalid. Check .env and docker-compose.yml.'
  }

  & $docker compose up -d --build --wait
  if ($LASTEXITCODE -ne 0) {
    throw 'The Docker stack did not start successfully. Check `docker compose ps` and `docker compose logs backend frontend`.'
  }

  Write-Host ''
  Write-Host 'Live Helpdesk is running entirely in Docker.'
  Write-Host 'Web app:       http://localhost:5173'
  Write-Host 'API:           http://localhost:3000/api'
  Write-Host 'Swagger:       http://localhost:3000/api/docs'
  Write-Host 'RabbitMQ UI:   http://localhost:15673'
  Write-Host 'AMQP:          localhost:5673'
  Write-Host ''
  Write-Host 'Check containers with: docker compose ps'
  Write-Host 'Stop containers and keep data with: docker compose stop'
} finally {
  Pop-Location
}
