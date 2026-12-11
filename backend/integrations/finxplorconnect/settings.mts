export const sandboxOrigin='https://sandbox.finxplorconnect.com';
export function readSettings(env:NodeJS.ProcessEnv){
  if(env.NPAY_ENV!=='local'||(env.FINXPLOR_ENV??'sandbox')!=='sandbox'||
     (env.FINXPLOR_BASE_URL??sandboxOrigin).replace(/\/$/,'')!==sandboxOrigin||
     !['true','false'].includes(env.FINXPLOR_EXECUTION_ENABLED??'false')||
     (env.FINXPLOR_EXECUTION_ENABLED==='true'&&(!env.FINXPLOR_TRIAL_AUTHORITY_SPKI||!env.FINXPLOR_SANDBOX_API_KEY))||
     (env.FINXPLOR_PRODUCTION_ENABLED??'false')!=='false')
    throw Error('FINXPLOR_CONFIGURATION_REQUIRED');
  const bounded=(key:string,defaultValue:number,min:number,max:number)=>{
    const input=env[key]??String(defaultValue);
    if(!/^\d{1,9}$/.test(input)||+input<min||+input>max)throw Error('FINXPLOR_CONFIGURATION_REQUIRED');
    return Number(input);
  };
  const read=env.FINXPLOR_READ_ENABLED??(env.FINXPLOR_SANDBOX_API_KEY?'true':'false');
  const lowBalanceMinor=env.FINXPLOR_LOW_USD_MINOR??'0';
  if(!/^(0|[1-9]\d{0,17})$/.test(lowBalanceMinor))throw Error('FINXPLOR_CONFIGURATION_REQUIRED');
  if(!['true','false'].includes(read))throw Error('FINXPLOR_CONFIGURATION_REQUIRED');
  return {enabled:read==='true',lowBalanceMinor,timeout:bounded('FINXPLOR_TIMEOUT_MS',10000,1000,30000),
    interval:bounded('FINXPLOR_SYNC_SECONDS',900,60,86400), freshness:bounded('FINXPLOR_FRESHNESS_SECONDS',300,1,86400),
    worker:env.FINXPLOR_WORKER_ENABLED==='true'};
}
