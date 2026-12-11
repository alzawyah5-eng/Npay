import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {accountPool} from '../../database/accounts.mjs';
import {configuredReads,pollJob,scheduleJobs} from '../../integrations/finxplorconnect/monitor.mjs';
import {readSettings} from '../../integrations/finxplorconnect/settings.mts';
import {createTrialWorkflow} from '../../integrations/finxplorconnect/trial.mjs';
export async function runFinxplorWorker(env,signal,once=false){
  const config=readSettings(env);
  if(!config.worker||signal.aborted)return;
  const pool=accountPool(env);
  try{
    const client=configuredReads(env,pool);
    const trial=createTrialWorkflow(pool,env);
    await scheduleJobs(pool);
    do{
      try{if(!await trial.runOnce())await pollJob(pool,client,{interval:config.interval,lowBalanceMinor:config.lowBalanceMinor});}
      catch{console.error('Finxplor monitoring job unavailable.');if(once)throw Error('FINXPLOR_WORKER_FAILED');}
      if(!once&&!signal.aborted)await delay(10000,undefined,{signal}).catch(()=>{});
    }while(!once&&!signal.aborted);
  }finally{await pool.end();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const stop=new AbortController();
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>stop.abort());
  try{
    if(!readSettings(process.env).worker)console.log('Finxplor read worker disabled. Set FINXPLOR_WORKER_ENABLED=true to schedule sandbox reads.');
    else await runFinxplorWorker(process.env,stop.signal,process.argv.includes('--once'));
  }catch{console.error('Finxplor read worker unavailable.');process.exitCode=1;}
}
