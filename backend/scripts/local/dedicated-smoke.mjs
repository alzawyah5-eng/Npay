import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {verifyContainer} from './dedicated-container.mjs';
import {rolePool} from '../../database/target.mjs';
import {id} from '../../database/seeds/dedicated.mjs';

export async function probeHttp(env,validate){
  const socket=createServer();socket.listen(0,'127.0.0.1');await once(socket,'listening');
  const port=socket.address().port;await new Promise(resolve=>socket.close(resolve));
  const child=spawn(process.execPath,[fileURLToPath(new URL('../../dist/api/src/main.js',import.meta.url))],{env:{...env,NPAY_PORT:String(port)},windowsHide:true,stdio:'ignore'});
  const stopped=once(child,'exit');
  try{
    let response;const base='http://127.0.0.1:'+port+'/v1';
    const deadline=Date.now()+90000;
    while(Date.now()<deadline){
      if(child.exitCode!==null)throw new Error('Npay API failed to start');
      try{response=await fetch(base+'/health',{signal:AbortSignal.timeout(5000)});if(response.ok)break;}catch{/* Wait for the owned API to finish initialization. */}
      await delay(250);
    }
    assert.equal(response?.status,200);assert.deepEqual(await response.json(),{status:'ready',synthetic:true,live:false});
    assert.equal((await fetch(base+'/agent/wallet')).status,401);
    if(validate)await validate(base);
    console.log('Compiled Npay API readiness and unauthenticated request verified.');
  }finally{if(child.exitCode===null)child.kill();await stopped;}
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  process.loadEnvFile(new URL('../../.env',import.meta.url));verifyContainer();
  await probeHttp(process.env);
  if(process.argv.includes('--synthetic')){
    const {pool}=rolePool('api'),c=await pool.connect(),request=randomUUID();
    try{
      await c.query('BEGIN');await c.query('SELECT npay_private.bind_actor($1)',[id('operator')]);
      const {rows:[r]}=await c.query("SELECT npay_private.request_topup($1,'125') AS id",[request]);assert.equal(r.id,request);await c.query('ROLLBACK');
      await c.query('BEGIN');await c.query('SELECT npay_private.bind_actor($1)',[id('operator')]);assert.equal((await c.query('SELECT id FROM npay.topup_requests WHERE id=$1',[request])).rowCount,0);
      console.log('Authorized synthetic top-up rolled back; absence confirmed on a new transaction.');
    }finally{await c.query('ROLLBACK');c.release();await pool.end();}
  }
}
