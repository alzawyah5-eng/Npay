import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const nextCli = fileURLToPath(new URL('../node_modules/next/dist/bin/next', import.meta.url));
const host = process.env.NPAY_BIND_HOST || '127.0.0.1';
const port = process.env.PORT || '3000';
if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
  throw new Error('PORT must be a valid TCP port.');
}

const child = spawn(process.execPath, [nextCli, 'start', '--hostname', host, '--port', port], {
  env: process.env,
  stdio: 'inherit',
});
child.on('error', (error) => {
  console.error('Could not start the Npay admin server:', error.message);
  process.exitCode = 1;
});
child.on('exit', (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal));
}
