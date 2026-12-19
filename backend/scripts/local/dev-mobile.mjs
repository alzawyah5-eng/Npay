import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(scriptDirectory, '../../..');
const apiHealthUrl = 'http://127.0.0.1:4100/v1/health';
const publicBase = 'https://caramel-unrented-thank.ngrok-free.dev';
const publicHealthUrl = `${publicBase}/v1/health`;
const ngrokApiUrl = 'http://127.0.0.1:4040/api/tunnels';
const tunnelPolicy = 'backend/infra/local/mobile-tunnel-policy.yml';
const children = new Set();
let stopping = false;

const delay = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

async function getJson(url, headers = {}) {
  try {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(2500) });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

async function apiReady() {
  const health = await getJson(apiHealthUrl);
  if (health?.status !== 'ready' || health?.application !== 'npay-accounts') return false;
  if (health.features?.aedDeliveryQuotes !== true) {
    throw new Error('The local Npay API on port 4100 predates AED transfer quotes. Restart it with the updated backend before running dev:mobile.');
  }
  return true;
}

async function publicTunnelReady() {
  const health = await getJson(publicHealthUrl, { 'ngrok-skip-browser-warning': '1' });
  return health?.status === 'ready' && health?.application === 'npay-accounts';
}

async function matchingTunnelExists() {
  const agent = await getJson(ngrokApiUrl);
  return Array.isArray(agent?.tunnels) && agent.tunnels.some((tunnel) =>
    tunnel.public_url === publicBase &&
    String(tunnel.config?.addr).replace(/\/$/, '') === 'http://127.0.0.1:4100');
}

function spawnTracked(command, args, label) {
  const child = spawn(command, args, {
    cwd: repositoryRoot,
    env: process.env,
    stdio: 'inherit',
    windowsHide: true,
  });
  child.label = label;
  children.add(child);
  child.once('close', () => children.delete(child));
  child.once('error', (error) => console.error(`${label} could not start: ${error.message}`));
  return child;
}

function npmChild(script) {
  const npmCli = process.env.npm_execpath;
  if (!npmCli) throw new Error('Run dev:mobile through npm.');
  return spawnTracked(process.execPath, [npmCli, 'run', script], `npm run ${script}`);
}

async function ensureApi() {
  if (await apiReady()) return null;
  console.log('Starting the validated local Npay API…');
  const child = npmChild('dev:local');
  // dev:local verifies migrations and compiles the backend before it listens.
  // On a cold start both can take longer than a minute.
  while (!stopping) {
    if (await apiReady()) return child;
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error('Local API startup exited before the API became ready.');
    }
    await delay(1000);
  }
  throw new Error('Local API startup was interrupted.');
}

async function ensureTunnel() {
  if (await publicTunnelReady()) return null;
  if (await matchingTunnelExists()) {
    for (let attempt = 0; attempt < 30 && !stopping; attempt += 1) {
      if (await publicTunnelReady()) return null;
      await delay(1000);
    }
    throw new Error('The configured Npay tunnel exists locally but is not reachable.');
  }

  console.log('Starting the restricted Npay mobile tunnel…');
  const child = spawnTracked('ngrok.exe', [
    'http', 'http://127.0.0.1:4100',
    `--url=${publicBase}`,
    `--traffic-policy-file=${tunnelPolicy}`,
    '--inspect=false',
  ], 'ngrok mobile tunnel');
  for (let attempt = 0; attempt < 45 && !stopping; attempt += 1) {
    if (await publicTunnelReady()) return child;
    if (child.exitCode !== null) throw new Error('The Npay mobile tunnel exited before becoming reachable.');
    await delay(1000);
  }
  throw new Error('The Npay mobile tunnel did not become reachable.');
}

async function stopChildren() {
  const running = [...children].filter((child) => child.exitCode === null);
  for (const child of running) child.kill('SIGINT');
  await Promise.race([
    Promise.all(running.map((child) => new Promise((resolvePromise) => child.once('close', resolvePromise)))),
    delay(3000),
  ]);
  for (const child of running) if (child.exitCode === null) child.kill();
}

process.on('SIGINT', () => { stopping = true; });
process.on('SIGTERM', () => { stopping = true; });

async function main() {
  let apiSupervisor;
  let tunnelSupervisor;
  try {
    apiSupervisor = await ensureApi();
    tunnelSupervisor = await ensureTunnel();
    console.log(`Npay mobile API ready at ${publicHealthUrl}`);
    console.log('Keep this command running while using the mobile app. Press Ctrl+C to stop services started by this command.');

    while (!stopping) {
      await delay(5000);
      if (!(await apiReady())) {
        if (apiSupervisor?.exitCode === null) continue;
        apiSupervisor = await ensureApi();
      }
      if (!(await publicTunnelReady())) {
        // A short public outage can occur while the existing tunnel reconnects.
        // Keep the local API alive and let that tunnel recover.
        if (tunnelSupervisor?.exitCode === null || await matchingTunnelExists()) continue;
        tunnelSupervisor = await ensureTunnel();
      }
    }
  } catch (error) {
    console.error(`Npay mobile startup stopped: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await stopChildren();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
