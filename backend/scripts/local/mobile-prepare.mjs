import {readdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
const cwd=resolve('agent-mobile'),preserved=new Map();
async function keep(path){for(const e of await readdir(path,{withFileTypes:true})){if(['.dart_tool','build','android','ios'].includes(e.name))continue;const full=resolve(path,e.name);if(e.isDirectory())await keep(full);else preserved.set(full,await readFile(full));}}
await keep(cwd);
const check=spawnSync('flutter',['--version','--machine'],{encoding:'utf8',shell:process.platform==='win32'});if(check.status!==0)throw new Error('Install pinned Flutter 3.50.0 before preparing mobile runners');if(JSON.parse(check.stdout).frameworkVersion!=='3.50.0')throw new Error('Flutter must match agent-mobile/.fvmrc (3.50.0)');
try{const r=spawnSync('flutter',['create','--platforms=android,ios','--project-name=npay_agent','--no-pub','.'],{cwd,encoding:'utf8',shell:process.platform==='win32'});if(r.status!==0)throw new Error(r.stderr);console.log(r.stdout);}finally{for(const [path,content] of preserved)await writeFile(path,content);}
console.log('Generated native runners; preserved existing source and manifests. Review debug cleartext loopback networking on your emulator before running.');
