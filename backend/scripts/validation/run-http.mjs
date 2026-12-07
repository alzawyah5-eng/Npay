import {spawn} from 'node:child_process';
import {resolve} from 'node:path';
const mode=process.argv[2]||'http',children=[];
async function available(url){try{await fetch(url,{signal:AbortSignal.timeout(500)});return true;}catch{return false;}}
async function waitFor(url,child){for(let i=0;i<240;i++){if(child.exitCode!==null)throw new Error('Owned local service exited during startup');if(await available(url))return;await new Promise(r=>setTimeout(r,500));}throw new Error(`Local readiness timeout: ${url}`);}
function start(args,cwd=resolve('.')){const child=spawn(process.execPath,args,{cwd,env:{...process.env,NEXT_TELEMETRY_DISABLED:'1'},stdio:['ignore','pipe','pipe']});child.stdout.on('data',()=>{});child.stderr.on('data',()=>{});children.push(child);return child;}
async function run(args,cwd=resolve('.')){const child=spawn(process.execPath,args,{cwd,stdio:'inherit'});await new Promise((ok,no)=>{child.on('exit',code=>code===0?ok():no(new Error(`Acceptance process exit ${code}`)));child.on('error',no);});}
if(await available('http://127.0.0.1:4100/v1/health'))throw new Error('API port already active; stop your local API before the owned test harness');
try{
  const api=start(['--env-file=backend/.env','backend/dist/api/src/main.js']);await waitFor('http://127.0.0.1:4100/v1/health',api);
  if(mode==='browser'){
    if(await available('http://localhost:3000'))throw new Error('Dashboard already running; stop it before the owned browser harness');
    const admin=start([resolve('master-admin/node_modules/next/dist/bin/next'),'start','--hostname','localhost'],resolve('master-admin'));await waitFor('http://localhost:3000',admin);
    await run([resolve('master-admin/node_modules/@playwright/test/cli.js'),'test'],resolve('master-admin'));
  }else{start(['--env-file=backend/.env','backend/dist/worker/src/main.js']);await run(['backend/tests/e2e/http.mjs']);}
}finally{for(const child of children.reverse())child.kill();}
