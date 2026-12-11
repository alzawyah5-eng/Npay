import {FinxplorError} from './client.mts';
import {accountPool} from '../../database/accounts.mjs';
import {configuredReads,overview,pollJob,recheckRead,scheduleJobs,watchStatus} from './monitor.mjs';
import {pairCode} from './discovery.mts';
import {readSettings} from './settings.mts';
import {receivingCurrency,scaledDecimal} from './transfers.mts';
import type {Currency} from './transfers.mts';

const [command,...args]=process.argv.slice(2);
const usage='finxplor -- sandbox-connection | currencies | wallet | payout-routes | transfer-options | exchange-rate USD/INR | quote USD/INR 1.00 | transfer-status ID | list-transfers | diagnostics | sync-once';
async function run(){
  if(!command||command==='--help'){console.log(usage);return;}
  const settings=readSettings(process.env),pool=accountPool(process.env);
  try{
    const executionEnabled=settings.enabled&&process.env.FINXPLOR_EXECUTION_ENABLED==='true';
    if(command==='diagnostics'&&!args.length)return {...await overview(pool),executionEnabled};
    const client=configuredReads(process.env,pool);
    switch(command){
      case 'sandbox-connection':
        if(args.length)break;
        await client.currencies();return {provider:'Finxplor',environment:'sandbox',authenticated:true,executionEnabled};
      case 'currencies':if(!args.length)return await client.currencies();break;
      case 'wallet':if(!args.length)return await client.wallet();break;
      case 'payout-routes':case 'routes':if(!args.length)return await client.payoutRoutes();break;
      case 'transfer-options':if(!args.length)return await client.merchantTransferOptions();break;
      case 'exchange-rate':if(args.length===1)return await client.exchangeRate(args[0]);break;
      case 'quote':{
        if(args.length===3)return await client.quote({currency:args[0] as Currency,amountMinor:args[2]},receivingCurrency(args[1]));
        if(args.length!==2)break;
        const [source,destination]=pairCode(args[0]).split('/');
        return await client.quote({currency:source as Currency,amountMinor:scaledDecimal(args[1],2).toString()},receivingCurrency(destination));
      }
      case 'status':case 'transfer-status':if(args.length===1)return await client.status(args[0]);break;
      case 'watch-status':if(args.length===1)return await watchStatus(pool,client,args[0]);break;
      case 'recheck':if(args.length===1||args.length===2)return await recheckRead(pool,args[0],args[1]);break;
      case 'list-transfers':case 'list':if(args.length<=1)return await client.list({page:args.length?Number(args[0]):1});break;
      case 'sync-once':{
        if(args.length)break;
        await scheduleJobs(pool);
        const results=[];
        for(let i=0;i<7;i++){
          const result=await pollJob(pool,client,{interval:settings.interval,lowBalanceMinor:settings.lowBalanceMinor});
          if(!result)break;
          results.push(result);
          if(result.code==='LOCAL_RATE_LIMIT'||result.code==='AUTH_001')break;
        }
        return results;
      }
    }
    throw Error('INVALID_COMMAND');
  }finally{await pool.end();}
}
try{const result=await run();if(result!==undefined)console.log(JSON.stringify(result,null,2));}
catch(e){
  const code=e instanceof Error&&/^[A-Z][A-Z0-9_]+$/.test(e.message)?e.message:'CHECK_FAILED';
  console.error(JSON.stringify({code,httpStatus:e instanceof FinxplorError?e.status:undefined}));process.exitCode=1;
}
