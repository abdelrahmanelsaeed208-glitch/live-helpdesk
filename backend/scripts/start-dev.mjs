import { spawn } from 'node:child_process';
import { createConnection } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repositoryDirectory = resolve(backendDirectory, '..');
const envPort = process.env.PORT;
const port = Number(envPort || 3000);
const healthUrl = `http://127.0.0.1:${port}/api/health`;

async function isHelpdeskApiReady() {
  try {
    const response = await fetch(healthUrl, { signal: AbortSignal.timeout(1000) });
    if (!response.ok) return false;
    const health = await response.json();
    return health.service === 'live-helpdesk' && health.status === 'ok';
  } catch {
    return false;
  }
}

function isPortOccupied() {
  return new Promise((resolveResult) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    socket.setTimeout(1000);
    socket.once('connect', () => {
      socket.destroy();
      resolveResult(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolveResult(true);
    });
    socket.once('error', () => resolveResult(false));
  });
}

if (await isHelpdeskApiReady()) {
  console.log(`[backend] Live Helpdesk API is already running at ${healthUrl}; reusing it.`);
} else if (await isPortOccupied()) {
  console.error(`[backend] Port ${port} is occupied by another service. Stop that process or configure a different PORT.`);
  process.exitCode = 1;
} else {
  const nestCli = resolve(repositoryDirectory, 'node_modules', '@nestjs', 'cli', 'bin', 'nest.js');
  const child = spawn(process.execPath, [nestCli, 'start', '--watch'], {
    cwd: backendDirectory,
    env: process.env,
    stdio: 'inherit',
  });

  const stopChild = () => child.kill('SIGTERM');
  process.once('SIGINT', stopChild);
  process.once('SIGTERM', stopChild);

  child.once('error', (error) => {
    console.error(`[backend] Could not start NestJS: ${error.message}`);
    process.exitCode = 1;
  });
  child.once('exit', (code, signal) => {
    process.exitCode = code ?? (signal ? 1 : 0);
  });
}
