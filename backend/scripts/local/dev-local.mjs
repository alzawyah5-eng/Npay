import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { createServer } from 'node:net';
import { connectionSettings, verifyLocalMode } from '../../database/target.mjs';

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(scriptDirectory, '../../..');
const backendEnvFile = resolve(scriptDirectory, '../../.env');

function loadAndValidateLocalConfiguration(env = process.env) {
  if (!env.NPAY_MIGRATION_DATABASE_URL) {
    try {
      process.loadEnvFile(backendEnvFile);
    } catch {
      throw new Error('Could not load backend/.env. Configure the existing local Npay environment first.');
    }
  }

  if (!env.NPAY_MIGRATION_DATABASE_URL?.trim()) {
    throw new Error('NPAY_MIGRATION_DATABASE_URL is required for local startup.');
  }
  if (env.NPAY_DISPOSABLE_DATABASE) {
    throw new Error('Local startup only permits the retained npay_local database.');
  }

  verifyLocalMode(env);
  // Validate the explicit local target before invoking the existing migration
  // runner. The runner repeats these checks on its own database connection.
  return connectionSettings('migrator', env, 'npay_local');
}

export async function isNpayApiReady(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/v1/health`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return false;
    const health = await response.json();
    return health.status === 'ready' && health.application === 'npay-accounts';
  } catch {
    return false;
  }
}

export function isLoopbackPortAvailable(port) {
  return new Promise((resolvePromise) => {
    const server = createServer();
    server.once('error', () => resolvePromise(false));
    server.listen(port, '127.0.0.1', () => {
      server.close((error) => resolvePromise(!error));
    });
  });
}

export async function runStartupSequence(runScript, {
  apiAlreadyReady = async () => false,
  apiPortAvailable = async () => true,
  onAlreadyReady = () => {},
} = {}) {
  const migrationExitCode = await runScript('db:migrate');
  if (migrationExitCode !== 0) return migrationExitCode;

  if (await apiAlreadyReady()) {
    onAlreadyReady();
    return 0;
  }
  if (!await apiPortAvailable()) {
    // A listener can finish starting, or respond after the first probe timed out.
    if (await apiAlreadyReady()) {
      onAlreadyReady();
      return 0;
    }
    throw new Error('The local API port is occupied by a process that did not identify as a ready Npay API. No process was stopped.');
  }
  return runScript('dev:api');
}

function runNpmScript(scriptName) {
  const npmCli = process.env.npm_execpath;
  if (!npmCli) return Promise.reject(new Error('Run dev:local through npm so the configured npm CLI can be reused.'));

  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [npmCli, 'run', scriptName], {
      cwd: repositoryRoot,
      env: process.env,
      stdio: 'inherit',
      windowsHide: true,
    });
    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (signal) {
        // Preserve Ctrl+C/termination semantics for npm and the API child.
        resolvePromise(signal === 'SIGINT' ? 130 : 1);
      } else {
        resolvePromise(code ?? 1);
      }
    });
  });
}

async function main() {
  try {
    loadAndValidateLocalConfiguration();
    const configuredPort = Number(process.env.NPAY_PORT || 4100);
    if (!Number.isInteger(configuredPort) || configuredPort < 1 || configuredPort > 65535) {
      throw new Error('NPAY_PORT must be a valid TCP port number.');
    }
    const exitCode = await runStartupSequence(runNpmScript, {
      apiAlreadyReady: () => isNpayApiReady(configuredPort),
      apiPortAvailable: () => isLoopbackPortAvailable(configuredPort),
      onAlreadyReady: () => console.log(`Npay API is already healthy on 127.0.0.1:${configuredPort}; leaving the existing process running.`),
    });
    if (exitCode !== 0) process.exitCode = exitCode;
  } catch (error) {
    // Only validation messages are emitted; never print environment values.
    console.error(`Npay local startup stopped: ${error.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
