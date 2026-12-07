import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {verifyContainer} from '../../scripts/local/dedicated-container.mjs';
import {rolePool,checkIdentity} from '../../database/target.mjs';
import {id} from '../../database/seeds/dedicated.mjs';
import {probeHttp} from '../../scripts/local/dedicated-smoke.mjs';
import {endpoints,conforms} from '../../packages/contracts/dedicated.mjs';

process.loadEnvFile(new URL('../../.env',import.meta.url));
if(process.env.NPAY_DISPOSABLE_DATABASE || process.env.PHOTONPAY_ENV!=='sandbox')throw Error('Requires npay_local and sandbox.');
verifyContainer();
const routes=['BDT_BKASH','PHP_GCASH'];
const marker=randomUUID();
const fixtureId=label=>"'"+id(label)+"'";
const bind=(role,actor)=>`RESET SESSION AUTHORIZATION;
SET LOCAL SESSION AUTHORIZATION npay_${role};
SELECT npay_private.bind_actor(${fixtureId(actor)});`;
const check=(condition,label)=>`SELECT 1 / CASE WHEN (${condition}) THEN 1 ELSE 0 END;
\\echo PASS ${label}`;
const jobs=[];
let sql=`BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
SELECT npay_private.lock_org(${fixtureId('org')});
SELECT member_id FROM npay_private.sandbox_merchants WHERE organization_id=${fixtureId('org')} \\gset
${check("NOT EXISTS(SELECT FROM npay_private.sandbox_transfers WHERE state NOT IN ('COMPLETED','CANCELLED'))",'queue free of active work before rehearsal')}
SELECT count(*)::text AS journal_count FROM npay.journals \\gset
`;
for(const [index,route] of routes.entries()){
  const iid=randomUUID(); jobs.push(iid);
  const result=index===0?'COMPLETED':'REVIEW';
  const prepare=`npay_private.prepare_sandbox_instruction('${iid}',${fixtureId('ben'+route)},'${route}',100,'offline-registration',123,:'member_id','offline-approval',repeat('a',64),'offline-network','USD',1000,:'expires','${iid}')`;
  const approve=`npay_private.approve_sandbox_instruction('${iid}',:'terms_digest','${iid}',repeat('${index+1}',64))`;
  const submit=`npay_private.submit_sandbox_transfer('${iid}',:'terms_digest','offline-consent',repeat('${index+3}',64))`;
  const claim=`npay_private.claim_sandbox_transfer(:'member_id',ARRAY['${route}'],ARRAY[repeat('a',64)])`;
  const arm=(amount,when='clock_timestamp()')=>`npay_private.arm_sandbox_submission(:'attempt_id','USD',${amount},'offline-provider-time',${when})`;
  const observed=`npay_private.record_sandbox_result(:'query_attempt','OBSERVED','${iid}','Success','123','${index===0?'offline-network':'conflicting-network'}','USD',800,'${route.slice(0,3)}',:'receive_minor','USD',10)`;
  sql+=`
${bind('api','maker')}
SELECT (clock_timestamp()+interval '5 minutes') AS expires \\gset
SELECT ${prepare};
${check(prepare+"='"+iid+"'::uuid",route+' proposal replay')}
SELECT terms_digest,receive_minor FROM npay_private.read_sandbox_transfer('${iid}') \\gset
SAVEPOINT denial;
\\set ON_ERROR_STOP off
SELECT ${approve};
\\set denial_state :SQLSTATE
\\set ON_ERROR_STOP on
ROLLBACK TO denial;
${check(":'denial_state'='42501'",route+' maker cannot check own instruction')}
${bind('api','checker')}
SELECT ${approve};
${check(approve+"='"+iid+"'::uuid",route+' independent approval and replay')}
${bind('api','operator2')}
${check("NOT EXISTS(SELECT FROM npay_private.read_sandbox_transfer('"+iid+"'))",route+' cross-agent reads denied')}
${bind('api','operator')}
SELECT ${submit};
${check(submit+"='"+iid+"'::uuid",route+' agent reservation and replay')}
SELECT request_no AS original_ref FROM npay_private.read_sandbox_transfer('${iid}') \\gset
${bind('worker','worker')}
${check("NOT EXISTS(SELECT FROM npay_private.claim_sandbox_transfer(:'member_id',ARRAY['"+route+"'],ARRAY[repeat('b',64)]))",route+' changed profile cannot dispatch')}
SELECT attempt_id,request_no,operation FROM ${claim} \\gset
${check(":'operation'='SUBMIT' AND :'request_no'=:'original_ref'",route+' committed reference used for submission')}
${check('NOT '+arm(1)+' AND NOT '+arm(2000,"clock_timestamp()-interval '2 minutes'"),route+' insufficient and stale backing denied')}
${check(arm(2000),route+' fresh matching balance recorded before POST')}
${check('NOT '+arm(2000),route+' single-use dispatch permit')}
RESET SESSION AUTHORIZATION;
UPDATE npay_private.sandbox_transfers SET next_at=clock_timestamp()-interval '1 minute' WHERE id='${iid}';
${bind('worker','worker')}
SELECT attempt_id AS query_attempt,operation,request_no FROM npay_private.claim_sandbox_transfer(:'member_id',ARRAY[]::text[],ARRAY[]::text[]) \\gset
${check(":'operation'='QUERY' AND :'request_no'=:'original_ref'",route+' crash recovery queries original reference without route configuration')}
SELECT npay_private.record_sandbox_result(:'query_attempt','UNKNOWN',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL);
${bind('api','operator')}
${check("(SELECT status='OUTCOME_UNKNOWN' FROM npay_private.read_sandbox_transfer('"+iid+"'))",route+' ambiguous payout held')}
RESET SESSION AUTHORIZATION;
UPDATE npay_private.sandbox_transfers SET next_at=clock_timestamp()-interval '1 minute' WHERE id='${iid}';
${bind('worker','worker')}
SELECT attempt_id AS query_attempt FROM ${claim} \\gset
SELECT ${observed};
SELECT ${observed};
SELECT npay_private.record_sandbox_result(:'attempt_id','ACCEPTED','${iid}',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL);
${bind('api','operator')}
${check("(SELECT status='"+result+"' AND actual_funding_minor='800' AND actual_fee_minor='10' AND actual_funding_currency='USD' FROM npay_private.read_sandbox_transfer('"+iid+"'))",route+' '+result+' and late submission result preserves canonical outcome')}
RESET SESSION AUTHORIZATION;
${check("(SELECT count(*)=1 FROM npay_private.sandbox_backing_checks WHERE transfer_id='"+iid+"') AND (SELECT count(*)=3 FROM npay_private.sandbox_observations WHERE transfer_id='"+iid+"')",route+' immutable backing and deduplicated observations')}
`;
  if(result==='REVIEW')sql+=`
${bind('api','operator')}
SAVEPOINT refused_cancel;
\\set ON_ERROR_STOP off
SELECT npay_private.manage_sandbox_transfer('${iid}','CANCEL',repeat('c',64));
\\set denial_state :SQLSTATE
\\set ON_ERROR_STOP on
ROLLBACK TO refused_cancel;
${check(":'denial_state'='23514'",'agent cannot cancel an armed payout')}
${bind('api','checker')}
SELECT npay_private.manage_sandbox_transfer('${iid}','RECHECK',repeat('c',64));
SELECT npay_private.manage_sandbox_transfer('${iid}','RECHECK',repeat('c',64));
${bind('worker','worker')}
SELECT operation,request_no FROM ${claim} \\gset
${check(":'operation'='QUERY' AND :'request_no'=:'original_ref'",'checker recheck queries the same reviewed order')}
RESET SESSION AUTHORIZATION;
`;
}
const expiring=randomUUID();jobs.push(expiring);
sql+=`${bind('api','maker')}
SELECT (clock_timestamp()+interval '4 seconds') AS short_expiry \\gset
SELECT npay_private.prepare_sandbox_instruction('${expiring}',${fixtureId('benBDT_BKASH')},'BDT_BKASH',100,'offline-registration',123,:'member_id',
  'offline-approval',repeat('a',64),'offline-network','USD',1000,:'short_expiry','${expiring}');
SELECT terms_digest FROM npay_private.read_sandbox_transfer('${expiring}') \\gset
${bind('api','checker')}
SELECT npay_private.approve_sandbox_instruction('${expiring}',:'terms_digest','${expiring}',repeat('e',64));
${bind('api','operator')}
SELECT npay_private.submit_sandbox_transfer('${expiring}',:'terms_digest','offline-consent',repeat('e',64));
${bind('worker','worker')}
SELECT pg_sleep(greatest(0,extract(epoch FROM (:'short_expiry'::timestamptz-clock_timestamp())))+0.02);
${check("npay_private.expire_sandbox_reservations(:'member_id')=1",'unarmed expired order released without a route profile')}
RESET SESSION AUTHORIZATION;
${check("(SELECT count(*)::text=:'journal_count' FROM npay.journals)",'sandbox activity isolated from both ledger books')}
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
${check("NOT EXISTS(SELECT FROM npay_private.sandbox_instructions WHERE id IN ("+jobs.map(v=>"'"+v+"'").join(',')+"))",'rehearsal rollback verified')}
`;
const run=spawnSync('docker',['--context','desktop-linux','exec','-i','npay-postgres','psql','-XqAtw','-v','ON_ERROR_STOP=1','-v','VERBOSITY=sqlstate','-U','npay_admin','-d','npay_local','-f','-'],
  {input:sql,encoding:'utf8',timeout:120000,windowsHide:true});
const passes=run.stdout?.split(/\r?\n/).filter(v=>v.startsWith('PASS '))??[];
if(run.status!==0)throw Error('Database rehearsal failed after '+(passes.at(-1)??'setup')+'; '+(run.stderr?.match(/psql:<stdin>:\d+: ERROR:\s+\w+/g)??[]).join(', '));
console.log(passes.join('\n'));

// Verify the compiled API operations using the ordinary API login. Only this process sees fixture route profiles.
const envForHttp={...process.env};
const memberId=process.env.PHOTONPAY_MEMBER_ID;
process.env.PHOTONPAY_ROUTES_JSON=JSON.stringify(Object.fromEntries(routes.map(route=>[route,{
  environment:'sandbox',memberId,approvalRef:'offline-approval',digitalWalletOperator:'offline-wallet',clearingNetworkName:'offline-network',
  fundingCurrency:'USD',feeBorneType:'OUR',usePobo:'N',paymentPurpose:'other_payout'}])));
const {execute}=await import('../../dist/api/src/modules/operations.js');
const {pool,settings}=rolePool('api');
const c=await pool.connect();
try{
  await checkIdentity(c,settings);
  await c.query('BEGIN');
  for(const route of routes){
    const api=async(name,actor,resource,body,key)=>{
      const schema=endpoints.find(e=>e.id===name);
      if(schema.body)assert.ok(conforms(schema.body,body));
      await c.query('SELECT npay_private.bind_actor($1)',[id(actor)]);
      const response=await execute(c,name,schema.access,resource,body,key,{});
      assert.ok(conforms(schema.response,response),name+' response schema');
      return response;
    };
    const ref=randomUUID();
    const instruction=await api('prepareSandbox','maker',undefined,{beneficiaryId:id('ben'+route),route,
      sendAmount:{currency:'AED',amountMinor:'100'},registrationNo:'offline-registration',contactId:'123',
      maxFundingDebit:{currency:'USD',amountMinor:'1000'},expiresAt:new Date(Date.now()+300000).toISOString(),sandboxPaymentRef:ref},ref);
    const read=()=>api('sandboxTransfer','operator',instruction.id,{},'');
    const quote=await read();assert.equal(quote.status,'QUOTED');
    await api('approveSandbox','checker',instruction.id,{termsDigest:quote.termsDigest,sandboxPaymentRef:ref},ref);
    await api('submitSandbox','operator',undefined,{sandboxInstructionId:instruction.id,termsDigest:quote.termsDigest,sandboxConsentRef:ref},ref);
    assert.equal((await read()).status,'RESERVED');
    await api('cancelSandbox','operator',instruction.id,{},ref);
    await api('cancelSandbox','operator',instruction.id,{},ref);
    assert.equal((await read()).status,'CANCELLED');
    console.log('PASS '+route+' compiled API proposal, terms, approval, reservation, cancellation and replay');
  }
  await c.query('ROLLBACK');
  const competitor=await pool.connect();
  let inFlight;
  try {
    for(const client of [c,competitor]){
      await client.query('BEGIN');
      await client.query("SET LOCAL lock_timeout='9s'");
      await client.query('SELECT npay_private.bind_actor($1)',[id('maker')]);
    }
    const body={beneficiaryId:id('benBDT_BKASH'),route:'BDT_BKASH',sendAmount:{currency:'AED',amountMinor:'100'},
      registrationNo:'offline-registration',contactId:'123',maxFundingDebit:{currency:'USD',amountMinor:'1000'},
      expiresAt:new Date(Date.now()+300000).toISOString(),sandboxPaymentRef:marker};
    const prepare=connection=>execute(connection,'prepareSandbox','maker',undefined,body,marker,{});
    const first=await prepare(c);
    inFlight=prepare(competitor).then(value=>({value}),error=>({error}));
    let waiting=false;
    for(let tries=0;tries<30&&!waiting;tries++){
      const {rows:[r]}=await c.query('SELECT pg_backend_pid()=ANY(pg_blocking_pids($1)) AS waiting',[competitor.processID]);
      waiting=r.waiting;if(!waiting)await delay(30);
    }
    assert.ok(waiting,'second API connection waited for the organization lock');
    await c.query('ROLLBACK');
    const second=await inFlight;if(second.error)throw second.error;
    assert.equal(second.value.id,first.id);
    console.log('PASS concurrent API proposals serialize and the waiting request recovers after rollback');
  }finally{
    await c.query('ROLLBACK');
    if(inFlight)await inFlight;
    await competitor.query('ROLLBACK');competitor.release();
  }
}finally{await c.query('ROLLBACK');c.release();await pool.end();}
await probeHttp(envForHttp,async base=>{
  for(const [method,path] of [['POST','treasury/sandbox-instructions'],['POST','treasury/sandbox-instructions/'+marker+'/approve'],['POST','transfers'],['GET','sandbox/transfers/'+marker],['POST','sandbox/transfers/'+marker+'/cancel'],['POST','treasury/sandbox-instructions/'+marker+'/recheck']]){
    const response=await fetch(base+'/'+path,{method});assert.equal(response.status,401);
  }
});
console.log(passes.length+' database assertions, two compiled API workflows and six HTTP authorization checks passed on npay_local.');
