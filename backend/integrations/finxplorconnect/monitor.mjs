import {createHash,randomUUID} from 'node:crypto';
import {FinxplorError,FinxplorReads} from './client.mts';
import {eligibleDestination} from './discovery.mts';
import {readSettings} from './settings.mts';

export const sandboxAccount='9bce915a-7c7c-4d12-b527-5536e4000001';
export const mockAccount='9bce915a-7c7c-4d12-b527-5536e4000002';
export async function scoped(pool,account,work){
  if(account!==sandboxAccount&&account!==mockAccount)throw Error('UNKNOWN_PROVIDER_ACCOUNT');
  const db=await pool.connect();
  try{
    await db.query('BEGIN');
    await db.query("SELECT set_config('npay.finxplor_account',$1,true)",[account]);
    const result=await work(db);
    await db.query('COMMIT');return result;
  }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
}
export function configuredReads(env,pool,transport=fetch){
  const settings=readSettings(env);
  if(!settings.enabled||!env.FINXPLOR_SANDBOX_API_KEY)throw Error('FINXPLOR_CONFIGURATION_REQUIRED');
  return new FinxplorReads(env.FINXPLOR_SANDBOX_API_KEY,transport,settings.timeout,()=>claimReadSlot(pool,sandboxAccount),
    quote=>saveQuote(pool,sandboxAccount,quote));
}
export function saveQuote(pool,account,quote){
  return scoped(pool,account,async db=>{
    const {rows:[row]}=await db.query(`INSERT INTO npay_app.finxplor_quotes(account_id,source_currency,source_minor,destination_currency)
      VALUES($1,$2,$3,$4) RETURNING id,observed_at`,[account,quote.source.currency,quote.source.amountMinor,quote.destination]);
    for(const method of quote.methods)await db.query(`INSERT INTO npay_app.finxplor_quote_methods(account_id,quote_id,method,rate,receive_minor)
      VALUES($1,$2,$3,$4,$5)`,[account,row.id,method.deliveryMethod,method.exchangeRate,method.receive.amountMinor]);
    return {npayQuoteId:row.id,observedAt:row.observed_at.toISOString()};
  });
}
export function claimReadSlot(pool,account){
  return scoped(pool,account,async db=>{
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[account]);
    const claim=await db.query(`INSERT INTO npay_app.finxplor_read_slots(account_id,slot,used_at)
      SELECT $1,n,clock_timestamp() FROM generate_series(1,10) n WHERE NOT EXISTS
      (SELECT 1 FROM npay_app.finxplor_read_slots s WHERE s.account_id=$1 AND s.slot=n AND s.used_at>clock_timestamp()-interval '1 minute')
      ORDER BY n LIMIT 1 ON CONFLICT(account_id,slot) DO UPDATE SET used_at=excluded.used_at RETURNING slot`,[account]);
    if(!claim.rowCount)throw new FinxplorError(429,'LOCAL_RATE_LIMIT');
  });
}
const topics=[['currencies',''],['routes',''],['wallet',''],['rate','USD/INR'],['rate','USD/BDT'],['rate','USD/PKR'],['history','']];
export async function scheduleJobs(pool,account=sandboxAccount){
  return scoped(pool,account,async db=>{
    for(const [kind,subject] of topics)await db.query(`INSERT INTO npay_app.finxplor_jobs(account_id,kind,subject)
      VALUES($1,$2,$3) ON CONFLICT(account_id,kind,subject) DO NOTHING`,[account,kind,subject]);
  });
}
export async function watchStatus(pool,client,id){
  if(typeof id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/.test(id)||['quote','payout-routes'].includes(id))
    throw Error('INVALID_TRANSACTION_ID');
  const registered=await scoped(pool,sandboxAccount,async db=>{
    const existing=await db.query("SELECT id FROM npay_app.finxplor_jobs WHERE account_id=$1 AND kind='status' AND subject=$2",[sandboxAccount,id]);
    if(existing.rowCount)return true;
    const known=await db.query(`SELECT 1 FROM npay_app.finxplor_observations o JOIN npay_app.finxplor_jobs j
      ON j.account_id=o.account_id AND j.id=o.job_id WHERE o.account_id=$1 AND j.kind='history'
      AND o.outcome<>'ERROR' AND o.details->'references' @> $2::jsonb LIMIT 1`,[sandboxAccount,JSON.stringify([{id}])]);
    if(!known.rowCount)return false;
    await db.query(`INSERT INTO npay_app.finxplor_jobs(account_id,kind,subject) VALUES($1,'status',$2)
      ON CONFLICT(account_id,kind,subject) DO NOTHING`,[sandboxAccount,id]);
    return true;
  });
  if(!registered)throw Error('SYNC_CONFIRMED_HISTORY_FIRST');
  return await pollJob(pool,client,{kind:'status',subject:id})??{kind:'status',code:'ALREADY_SCHEDULED_OR_PAUSED'};
}
export async function recheckRead(pool,kind,subject=''){
  if(!topics.some(([k,s])=>kind===k&&subject===s))throw Error('UNKNOWN_JOB');
  return scoped(pool,sandboxAccount,async db=>{
    const {rowCount}=await db.query(`UPDATE npay_app.finxplor_jobs SET paused=false,due_at=clock_timestamp(),failures=0,
      checkpoint=CASE WHEN kind='history' THEN '{}'::jsonb ELSE checkpoint END
      WHERE account_id=$1 AND kind=$2 AND subject=$3 AND (lease IS NULL OR due_at<=clock_timestamp())`,[sandboxAccount,kind,subject]);
    return {scheduled:rowCount===1};
  });
}
const hash=data=>createHash('sha256').update(JSON.stringify(data)).digest();
export async function readJob(client,job,{lowBalanceMinor='0',maxPages=100}={}){
  const pageState=job.checkpoint;
  let details,code='OBSERVED',outcome='OBSERVED',checkpoint={},soon=false,pause=false;
  switch(job.kind){
    case 'wallet':{
      details=await client.wallet();
      if(details.currency!=='USD')code='FUNDING_CURRENCY_MISMATCH';
      else if(details.status!=='active')code='WALLET_INACTIVE';
      else if(details.currency==='USD'&&BigInt(details.available.amountMinor)<=BigInt(lowBalanceMinor))code='LOW_AVAILABLE_BALANCE';
      else if(details.limits.perTransaction===null)code='TRANSACTION_LIMIT_UNKNOWN';
      break;
    }
    case 'currencies':details=await client.currencies();break;
    case 'routes':{
      const entitlements=await client.currencies();
      const options=await client.transferOptions();
      details={options:options.map(o=>({...o,eligible:eligibleDestination(entitlements,o.currency)}))};
      const keys=details.options.filter(o=>o.eligible).map(o=>o.optionId).sort();
      const catalogue=details.options.map(o=>o.optionId).sort();
      if(pageState.keys?.some(k=>!keys.includes(k))||pageState.catalogue?.some(k=>!catalogue.includes(k)))code='ROUTE_REMOVED';
      else if(catalogue.length&&!keys.length)code='DESTINATION_PERMISSION_UNVERIFIED';
      checkpoint={keys,catalogue};break;
    }
    case 'rate':
      details=await client.exchangeRate(job.subject);
      if(details.validity!=='CURRENT')code='RATE_'+details.validity;
      break;
    case 'history':{
      const page=pageState.page??1;
      const result=await client.list({limit:50,page});
      const p=result.pagination;
      const ids=result.rows.map(row=>row.transactionId);
      const seen=new Set(pageState.seen??[]);
      const identifiable=ids.every(id=>id!==null);
      for(const id of ids.filter(Boolean)){
        const digest=hash(id).toString('hex');
        if(seen.has(digest))throw Error('DUPLICATE_LIST_REFERENCE');
        seen.add(digest);
      }
      if(pageState.total!==undefined&&pageState.total!==p.total)throw Error('SCAN_TOTAL_CHANGED');
      if(p.total>500||page>maxPages||(p.hasNextPage&&page>=maxPages))throw Error('SCAN_BOUND_EXCEEDED');
      if(!identifiable&&p.hasNextPage)throw Error('UNIDENTIFIABLE_LIST_PAGE');
      details={page,total:p.total,rows:result.rows.length,lastPage:!p.hasNextPage,settlementVerified:false};
      if(p.hasNextPage){checkpoint={page:page+1,seen:[...seen],total:p.total};soon=true;}
      else if(p.total>0)code='UNVERIFIED_LIST_ITEMS';
      details.references=result.rows.filter(row=>row.transactionId).map(row=>({id:row.transactionId,status:row.providerStatus??null}));
      break;
    }
    case 'status':{
      details=await client.status(job.subject);
      const status=details.providerStatus;
      if(status!=='Processing'||job.polls>=23){
        code=status==='Completed'?'COMPLETION_REQUIRES_EVIDENCE':status==='Processing'?'POLL_LIMIT_REACHED':'UNKNOWN_PROVIDER_STATUS';
        pause=true;
      }
      if(pageState.lastStatus==='Completed'&&status!=='Completed'){code='CONTRADICTORY_STATUS';pause=true;}
      checkpoint={lastStatus:status};break;
    }
    default:throw Error('UNKNOWN_JOB');
  }
  if(Buffer.byteLength(JSON.stringify(details))>131072||Buffer.byteLength(JSON.stringify(checkpoint))>49152)
    throw Error('OBSERVATION_SIZE_LIMIT');
  if(code!=='OBSERVED')outcome='ALERT';
  return {details,outcome,code,checkpoint,soon,pause};
}
export async function pollJob(pool,client,{account=sandboxAccount,interval=900,lowBalanceMinor='0',kind=undefined,subject=undefined}={}){
  const lease=randomUUID();
  const job=await scoped(pool,account,async db=>(await db.query(`WITH due AS (
    SELECT id FROM npay_app.finxplor_jobs WHERE account_id=$1 AND NOT paused AND due_at<=clock_timestamp()
    AND ($3::text IS NULL OR kind=$3) AND ($4::text IS NULL OR subject=$4) ORDER BY due_at,id FOR UPDATE SKIP LOCKED LIMIT 1)
    UPDATE npay_app.finxplor_jobs j SET lease=$2,due_at=clock_timestamp()+interval '2 minutes'
    FROM due WHERE j.id=due.id RETURNING j.*`,[account,lease,kind??null,subject??null])).rows[0]);
  if(!job)return null;
  let result;
  try{result=await readJob(client,job,{lowBalanceMinor});}
  catch(e){
    const code=e instanceof Error&&/^[A-Z][A-Z0-9_]{1,63}$/.test(e.message)?e.message:'READ_FAILED';
    const http=e instanceof FinxplorError?e.status:0;
    const transient=[0,429,500,502,503,504].includes(http)&&e instanceof FinxplorError;
    result={outcome:'ERROR',code,details:{http},pause:!transient||job.failures>=2,checkpoint:job.checkpoint};
  }
  return scoped(pool,account,async db=>{
    const locked=await db.query('SELECT id FROM npay_app.finxplor_jobs WHERE id=$1 AND account_id=$2 AND lease=$3 FOR UPDATE',[job.id,account,lease]);
    if(!locked.rowCount)return null;
    const {details,code,outcome}=result;
    if(outcome==='ERROR'&&code==='LOCAL_RATE_LIMIT'){
      await db.query(`UPDATE npay_app.finxplor_jobs SET lease=NULL,due_at=clock_timestamp()+interval '65 seconds'
        WHERE account_id=$1 AND id=$2`,[account,job.id]);
      return {kind:job.kind,subject:job.subject,code,outcome:'DEFERRED'};
    }
    const {rows:[event]}=await db.query(`INSERT INTO npay_app.finxplor_observations(account_id,job_id,lease,outcome,code,digest,details)
      VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,[account,job.id,lease,outcome,code,hash(details),details]);
    if(outcome!=='ERROR'&&job.kind==='wallet')await db.query(`INSERT INTO npay_app.finxplor_wallet_snapshots VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
      [event.id,account,details.currency,details.balance.amountMinor,details.available.amountMinor,details.limits.daily.amountMinor,
       details.limits.monthly.amountMinor,details.limits.perTransaction?.amountMinor??null]);
    if(outcome!=='ERROR'&&job.kind==='rate')await db.query(`INSERT INTO npay_app.finxplor_rate_observations VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [event.id,account,details.currencyPair,details.exchangeRate,details.masterBuy,details.masterSell,details.margin,details.effectiveFrom,details.validUntil]);
    if(outcome!=='ERROR'&&job.kind==='history'){
      const pending=details.references.filter(ref=>ref.status==='Processing').map(ref=>ref.id);
      await db.query(`INSERT INTO npay_app.finxplor_jobs(account_id,kind,subject)
        SELECT $1,'status',ref FROM unnest($2::text[]) AS ref
        ON CONFLICT(account_id,kind,subject) DO NOTHING`,[account,pending]);
    }
    const pollInterval=job.kind==='status'?Math.min(86400,interval*2**Math.min(job.polls,4)):interval;
    const delay=outcome==='ERROR'?60*2**Math.min(job.failures,3):result.soon?15:pollInterval;
    await db.query(`UPDATE npay_app.finxplor_jobs SET lease=NULL,paused=$3,checkpoint=$4,
      failures=CASE WHEN $5='ERROR' THEN failures+1 ELSE 0 END,polls=polls+1,
      last_success=CASE WHEN $5='ERROR' THEN last_success ELSE clock_timestamp() END,
      due_at=clock_timestamp()+($6::integer * interval '1 second') WHERE id=$1 AND account_id=$2`,
      [job.id,account,!!result.pause,result.checkpoint,outcome,delay+Math.floor(Math.random()*10)]);
    return {kind:job.kind,subject:job.subject,code,outcome};
  });
}
export async function overview(pool,account=sandboxAccount){
  return scoped(pool,account,async db=>{
    const {rows:jobs}=await db.query(`SELECT j.kind,j.subject,j.paused,j.last_success,j.due_at,
      last.outcome,last.code,last.recorded_at,last.details,prior.details AS last_success_details FROM npay_app.finxplor_jobs j
      LEFT JOIN LATERAL (SELECT outcome,code,recorded_at,details FROM npay_app.finxplor_observations o
        WHERE o.account_id=j.account_id AND o.job_id=j.id ORDER BY recorded_at DESC,id DESC LIMIT 1) last ON true
      LEFT JOIN LATERAL (SELECT details FROM npay_app.finxplor_observations p WHERE
        last.outcome='ERROR' AND p.account_id=j.account_id AND p.job_id=j.id AND p.outcome<>'ERROR'
        ORDER BY p.recorded_at DESC,p.id DESC LIMIT 1) prior ON true
      WHERE j.account_id=$1 ORDER BY j.kind,j.subject LIMIT 150`,[account]);
    const {rows:audit}=await db.query(`SELECT j.kind,j.subject,o.code,o.outcome,o.recorded_at FROM npay_app.finxplor_observations o
      JOIN npay_app.finxplor_jobs j ON j.id=o.job_id AND j.account_id=o.account_id
      WHERE o.account_id=$1 ORDER BY recorded_at DESC,o.id DESC LIMIT 50`,[account]);
    const {rows:transfers}=await db.query(`SELECT reference,last_reported_status,last_seen,contradictory
      FROM npay_app.finxplor_transfer_history WHERE account_id=$1
      ORDER BY last_seen DESC,reference LIMIT 50`,[account]);
    return {environment:account===mockAccount?'mock':'sandbox',executionEnabled:false,jobs,audit,transfers};
  });
}
