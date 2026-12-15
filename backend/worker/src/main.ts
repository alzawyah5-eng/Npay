import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Persistence } from '../../database/persistence.mjs';
import { config } from '../../packages/config/index.mjs';
import {drain,scopes} from './jobs/observations.js';
import {dispatchSandbox,sandboxRuntime} from '../../packages/provider-photonpay/dispatch.mjs';
@Module({}) class WorkerModule {}
async function runDedicatedWorker() {
  config(process.env,'worker');
  const repository=new Persistence('worker'),app=await NestFactory.createApplicationContext(WorkerModule,{logger:['error','warn']});
  const sandbox=sandboxRuntime();
  let stopped=false, nextSnapshot=0;
  for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{stopped=true;});
  while(!stopped){
    try{
      await repository.ready();
      const principals=await scopes(repository);
      if(process.argv.includes('--check')) { console.log('Npay worker database ready');break; }
      if(process.env.NPAY_ENV==='staging' && Date.now()>=nextSnapshot){
        await repository.pool.query('SELECT npay_private.refresh_staging_mock_balance()');
        nextSnapshot=Date.now()+60000;
      }
      for(const principal of principals){
        await drain(repository,principal);
        await dispatchSandbox(repository,principal,sandbox);
      }
      if(process.argv.includes('--once'))break;
    }catch{
      console.error('Npay worker database unavailable');
      if(process.argv.includes('--check')||process.argv.includes('--once')){process.exitCode=1;break;}
    }
    await new Promise(resolve=>setTimeout(resolve,2000));
  }
  await repository.close();await app.close();
}
if (process.env.NPAY_ENV!=='staging' && process.env.N_PAY_DB_URL && !process.env.NPAY_WORKER_DATABASE_URL) {
  const script = import.meta.url.includes('/dist/') ? '../../../scripts/local/production-reconcile.mjs' : '../../scripts/local/production-reconcile.mjs';
  await import(new URL(script,import.meta.url).href);
} else {
  await runDedicatedWorker();
}
