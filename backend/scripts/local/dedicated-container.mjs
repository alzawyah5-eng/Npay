import {execFileSync} from 'node:child_process';

function docker(args) {
  return execFileSync('docker', ['--context', 'desktop-linux', ...args], {
    encoding: 'utf8', timeout: 60000, windowsHide: true, stdio: ['ignore','pipe','pipe'],
  }).trim();
}

export function verifyContainer({start = false} = {}) {
  // Narrow templates keep .Config.Env out of the process and its output.
  const format = '{"name":{{json .Name}},"image":{{json .Config.Image}},"bindings":{{json .HostConfig.PortBindings}},' +
    '"mounts":{{json .Mounts}},"status":{{json .State.Status}},"ports":{{json .NetworkSettings.Ports}}}';
  const {name,image,bindings,mounts,status,ports:networkPorts} =
    JSON.parse(docker(['inspect','--type','container','--format',format,'npay-postgres']));
  const ports = bindings?.['5432/tcp'];
  if (name !== '/npay-postgres' || !/^(?:docker\.io\/library\/)?postgres:17(?:$|[.-])/.test(image) ||
      ports?.length !== 1 || ports[0].HostIp !== '127.0.0.1' || ports[0].HostPort !== '5433' ||
      !mounts.some(m => m.Type === 'volume' && m.Name === 'npay-postgres-data' &&
        m.Destination === '/var/lib/postgresql/data' && m.RW)) {
    throw new Error('Dedicated Npay container configuration conflicts with the required image, volume or host port');
  }
  if (start && ['created','exited'].includes(status)) {
    docker(['start','npay-postgres']);
    return verifyContainer();
  }
  if (status !== 'running') throw new Error('Verified Npay container state: ' + status);
  const live = networkPorts?.['5432/tcp'];
  if (!live?.some(p => p.HostIp === '127.0.0.1' && p.HostPort === '5433')) {
    throw new Error('Npay host port mapping is not active');
  }
  console.log('desktop-linux / npay-postgres / ' + image + ' / npay-postgres-data / 127.0.0.1:5433 -> 5432');
}
