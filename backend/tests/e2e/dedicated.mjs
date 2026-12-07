import assert from 'node:assert/strict';
import {createHash,createHmac,randomBytes,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {writeFile,mkdir} from 'node:fs/promises';
import {verifyContainer} from '../../scripts/local/dedicated-container.mjs';
import {createFresh,dropDisposable} from '../../scripts/local/dedicated-backup.mjs';
import {probeHttp} from '../../scripts/local/dedicated-smoke.mjs';
import {databaseRoles,connectionSettings} from '../../database/target.mjs';
import {Persistence} from '../../database/persistence.mjs';
import {migrate} from '../../database/migrations.mjs';
import {seed,id} from '../../database/seeds/dedicated.mjs';
import {MockPhotonPay} from '../../packages/provider-photonpay/index.mjs';
import {callbackServer} from '../../dist/worker/src/jobs/mock-callback.js';
import {drain} from '../../dist/worker/src/jobs/observations.js';
import {readReconciliation} from '../../scripts/local/reconcile.mjs';

if(!process.argv.includes('--disposable-test'))throw new Error('A fresh --disposable-test target is required.');
process.loadEnvFile(new URL('../../.env',import.meta.url));
verifyContainer();
const name='npay_test_http_'+randomUUID().replaceAll('-','').slice(0,12);
const env={...process.env,NPAY_TEST_MODE:'explicit-disposable',NPAY_DISPOSABLE_DATABASE:name};
for(const [role,[variable]] of Object.entries(databaseRoles)){
  connectionSettings(role);
  const url=new URL(env[variable]);url.pathname='/'+name;env[variable]=url.href;
}
env.NPAY_MIGRATION_URL=env.NPAY_MIGRATION_DATABASE_URL;
const migration=new Persistence('migrator',env),api=new Persistence('api',env),worker=new Persistence('worker',env);
const reconciler=new Persistence('reconciler',env);
const tokens={},passed=[];
let created=false;
const money=amountMinor=>({currency:'AED',amountMinor});
async function check(label,fn){await fn();passed.push(label);console.log('PASS',label);}
async function fixtures(){
  const c=await migration.pool.connect();
  try{
    await c.query('BEGIN');await c.query('SET LOCAL ROLE npay_owner');await seed(c);
    for(const role of ['operator','operator2','maker','checker','compliance','expired','revoked','staleMfa']){
      tokens[role]=randomBytes(32).toString('hex');
      // Identical to the disposable session setup in the database acceptance suite.
      const principal=role==='staleMfa'?'maker':['expired','revoked'].includes(role)?'operator':role;
      await c.query(`INSERT INTO npay.sessions(organization_id,principal_id,token_digest,mfa_at,expires_at,revoked_at)
        VALUES($1,$2,$3,now()-$4::interval,now()+$5::interval,CASE WHEN $6 THEN now() END)`,
        [id('org'),id(principal),createHash('sha256').update(tokens[role]).digest(),
        role==='staleMfa'?'10 minutes':'0 minutes',role==='expired'?'-1 minute':'5 minutes',role==='revoked']);
    }
    await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
try{
  createFresh(name,()=>{created=true;});
  await migrate(migration.pool,migration.settings,true);
  await probeHttp(env,async base=>{
    await fixtures();
    const request=async(role,path,body,key=randomUUID(),expected=200)=>{
      const r=await fetch(base+'/'+path,{method:body===undefined?'GET':'POST',redirect:'error',
        headers:{Authorization:'Bearer '+tokens[role],'Content-Type':'application/json','Idempotency-Key':key},
        ...(body===undefined?{}:{body:JSON.stringify(body)})});
      const data=await r.json();assert.equal(r.status,expected,path+' '+(data.error?.code??r.status));
      if(expected>=400){assert.equal(data.error.requestId,r.headers.get('x-correlation-id'));assert(Array.isArray(data.error.fieldErrors));}
      return data;
    };
    const agent='operator',maker='maker',checker='checker';
    let topup,allocation,approval,posted;
    await check('Invalid JSON and oversized requests return redacted correlated errors',async()=>{
      for(const [body,status] of [['{',400],[JSON.stringify({text:'x'.repeat(17000)}),413]]){
        const res=await fetch(base+'/agent/top-up-requests',{method:'POST',headers:{'Content-Type':'application/json'},body});
        assert.equal(res.status,status);const problem=await res.json();
        assert.equal(problem.error.requestId,res.headers.get('X-Correlation-Id'));
        assert.deepEqual(Object.keys(problem.error).sort(),['code','fieldErrors','message','requestId']);
      }
    });
    await check('Expired, revoked, unrecognized and stale finance MFA sessions are denied',async()=>{
      for(const role of ['expired','revoked','staleMfa','unknown'])await request(role,'me',undefined,undefined,401);
    });
    await check('Wallet scope and rejection of caller identity and invalid monetary input',async()=>{
      assert.equal((await request(agent,'me')).agentId,id('A'));
      assert.deepEqual((await request(agent,'agent/wallet')).available,money('0'));
      await request(maker,'agent/wallet',undefined,undefined,403);
      await request(agent,'agent/top-up-requests',{amount:money('1'),agentId:id('B')},undefined,400);
      await request(agent,'agent/top-up-requests',{amount:money('1000000000000')},undefined,400);
      await request(agent,'agent/top-up-requests',{amount:money(100)},undefined,400);
    });
    await check('Verified fixture funding, separate settlement opening and once-only issuance',async()=>{
      const digest=createHash('sha256').update(tokens.checker).digest();
      await api.authenticated(digest,c=>c.query('SELECT npay_private.post_settlement_opening($1,$2)',[id('funding'),id('openingStatement')]));
      const path='treasury/funding/'+id('funding')+'/issue';
      await request(maker,path,{},undefined,403);
      const key=randomUUID(),a=await request(checker,path,{},key);
      assert.deepEqual(await request(checker,path,{},key),a);assert.deepEqual(a.resultingBalance,money('200000'));
    });
    await check('Concurrent identical top-ups and allocation requests bind actor, amount and key',async()=>{
      const key=randomUUID(),body={amount:money('160000')};
      const [a,b]=await Promise.all([request(agent,'agent/top-up-requests',body,key),request(agent,'agent/top-up-requests',body,key)]);
      assert.deepEqual(a,b);topup=a.id;
      await request(agent,'agent/top-up-requests',{amount:money('155000')},key,409);
      const input={amount:body.amount,topupId:topup,kind:'ALLOCATE',agentId:id('A')};
      const akey=randomUUID();allocation=(await request(maker,'treasury/allocations',input,akey)).id;
      assert.equal((await request(maker,'treasury/allocations',input,akey)).id,allocation);
      await request(checker,'treasury/allocations',input,undefined,403);
    });
    await check('Independent approval, durable posting and original approval replay after post',async()=>{
      const path='treasury/allocations/'+allocation;
      approval=await request(maker,path);
      const reviewed={expectedVersion:approval.version,agentId:approval.agentId,amount:approval.amount,kind:approval.kind};
      await request(maker,path+'/approve',reviewed,approval.approvalKey,403);
      await request('compliance',path,undefined,undefined,404);
      await request(checker,path+'/approve',{...reviewed,amount:money('1')},approval.approvalKey,409);
      await request(checker,path+'/approve',reviewed,approval.approvalKey);
      assert.deepEqual((await request(agent,'agent/wallet')).available,money('0'));
      const k=randomUUID();posted=await request(checker,path+'/post',{},k);
      assert.deepEqual(await request(checker,path+'/post',{},k),posted);
      assert.equal((await request(checker,path+'/approve',reviewed,approval.approvalKey)).approvedVersion,2);
      assert.deepEqual((await request(agent,'agent/wallet')).available,money('160000'));
    });
    await check('Keyset pages, inaccessible resources and bounded field-safe responses',async()=>{
      const first=await request(agent,'agent/top-up-requests?limit=1');
      const second=await request(agent,'agent/top-up-requests?limit=1&cursor='+first.nextCursor);
      assert.notEqual(first.items[0].id,second.items[0].id);
      const window='from=2000-01-01T00:00:00.000Z&until=2001-01-01T00:00:00.000Z';
      const empty=await request(agent,'agent/top-up-requests?'+window);assert.equal(empty.items.length,0);
      assert.deepEqual(empty.period,{fromInclusive:'2000-01-01T00:00:00.000Z',untilExclusive:'2001-01-01T00:00:00.000Z',timeZone:'UTC'});
      await request(agent,'agent/top-up-requests?'+window+'&cursor='+first.nextCursor,undefined,undefined,400);
      assert.equal((await request('operator2','agent/top-up-requests?limit=1')).items.length,0);
      await request(agent,'transfers?limit=101',undefined,undefined,400);
      await request(agent,'transfers?cursor=invalid',undefined,undefined,400);
      await request(agent,'transfers?organization=other',undefined,undefined,400);
      await request('operator2','transfers/'+id('BDT_BKASH'),undefined,undefined,404);
    });
    const callback=callbackServer(worker,env.NPAY_WEBHOOK_KEY);
    callback.listen(0,'127.0.0.1');await once(callback,'listening');
    const endpoint='http://127.0.0.1:'+callback.address().port+'/v1/webhooks/mock';
    async function send(event,{tamper=false,age=0,status=202}={}){
      const bytes=JSON.stringify(event),timestamp=String(Math.floor(Date.now()/1000)-age);
      const sig=createHmac('sha256',Buffer.from(env.NPAY_WEBHOOK_KEY,'hex')).update('npay.mock.v1.'+timestamp+'.'+bytes).digest('hex');
      const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','X-Npay-Timestamp':timestamp,'X-Npay-Mock-Signature':'v1='+(tamper?'0'.repeat(64):sig)},body:bytes});
      assert.equal(r.status,status);await r.arrayBuffer();
    }
    const external=new MockPhotonPay({orders:{},opening:'200000',asOf:Date.now()});
    const workerId=id('worker'),claim=()=>worker.transaction(workerId,async c=>(await c.query('SELECT * FROM npay_private.claim_work()')).rows[0]);
    try{
      for(const route of ['BDT_BKASH','PHP_GCASH']){
        const tid=id(route),path='transfers/'+tid;let job,ack;
        await check(route+' reserved from existing verified intent and the worker claimed one stable reference',async()=>{
          const key=randomUUID();const hold=await request(agent,path+'/reserve',{},key);
          assert.deepEqual(await request(agent,path+'/reserve',{},key),hold);
          assert.equal((await request(agent,path)).status,'RESERVED');
          ack=await request(agent,path+'/receipt');assert.equal(ack.kind,'RESERVATION_ACKNOWLEDGEMENT');assert.equal(ack.status,'RESERVED');
          job=await claim();assert.equal(job.transfer_id,tid);assert.equal(job.operation,'SUBMIT');
        });
        const debit=(await worker.transaction(workerId,async c=>(await c.query('SELECT amount_minor FROM npay.reservations WHERE transfer_id=$1',[tid])).rows[0])).amount_minor;
        // The synthetic provider is outside the financial transaction. Timing out hides its response, never its accepted order.
        const order=external.submitPayout(job.provider_ref,debit,'success');
        const event={providerRef:order.reference,eventId:'SYNTH-'+route+'-paid',currency:'AED',amountMinor:order.debit,outcome:'PAID'};
        if(route==='PHP_GCASH')await check('Ambiguous acceptance retains capacity then queries the same reference after lease expiry',async()=>{
          await send({...event,eventId:'SYNTH-timeout',amountMinor:'0',outcome:'UNKNOWN'});await drain(worker,workerId);
          assert.equal((await request(agent,path)).status,'OUTCOME_UNKNOWN');
          assert.deepEqual(await request(agent,path+'/receipt'),ack);
          assert.deepEqual((await request(agent,'agent/wallet')).reserved,money(debit));
          await delay(30500);const retry=await claim();assert.equal(retry.operation,'QUERY');assert.equal(retry.provider_ref,order.reference);
          assert.equal(external.queryPayout(retry.provider_ref).status,'COMPLETED');
        });
        await check(route+' signed evidence, duplicate/late callback, immutable receipt and cross-agent denial',async()=>{
          await send(event,{tamper:true,status:401});await send(event,{age:300,status:401});
          await send(event);await send(event);await send({...event,amountMinor:'1'},{status:409});
          // A new normal worker process must consume the committed inbox without an in-memory handoff.
          await promisify(execFile)(process.execPath,[fileURLToPath(new URL('../../dist/worker/src/main.js',import.meta.url)),'--once'],{env,windowsHide:true,timeout:90000});
          await send({...event,eventId:'SYNTH-'+route+'-late',amountMinor:'0',outcome:'ACCEPTED'});await drain(worker,workerId);
          assert.equal((await request(agent,path)).status,'COMPLETED');
          const receipt=await request(agent,path+'/receipt');assert.equal(receipt.kind,'COMPLETED_RECEIPT');
          assert.notEqual(receipt.id,ack.id);assert.equal(receipt.reference,ack.reference);
          assert.equal(receipt.recipientAmount.currency,route.slice(0,3));assert.equal(receipt.route,route);
          await request('operator2',path+'/receipt',undefined,undefined,404);
        });
      }
    }finally{callback.close();await once(callback,'close');}
    await check('Final wallet and mock external statement reconcile both independently completed transfers',async()=>{
      const wallet=await request(agent,'agent/wallet');assert.deepEqual(wallet.available,money('39000'));assert.deepEqual(wallet.reserved,money('0'));
      assert.equal(external.listStatementEntries().length,2);assert.equal(external.getBalanceSnapshot().minor,'79000');
      const report=await readReconciliation(reconciler);
      assert.equal(report.unresolved,'0');assert.equal(report.books.length,2);assert(report.books.every(b=>b.mismatches===0));
    });
    await check('Scoped beneficiary metadata, posted notifications and commission accruals remain separate from capacity',async()=>{
      const beneficiaries=await request(agent,'beneficiaries');assert.equal(beneficiaries.items.length,2);
      assert.deepEqual(Object.keys(beneficiaries.items[0]).sort(),['createdAt','customerId','id','route','version']);
      const notifications=await request(agent,'agent/notifications');assert.equal(notifications.items[0].journalId,posted.journalId);
      const commissions=await request(agent,'commissions');assert.equal(commissions.items.length,2);
      assert(commissions.items.every(c=>c.accrued.amountMinor==='50'&&c.reversed.amountMinor==='0'));
      for(const path of ['beneficiaries','agent/notifications','commissions'])assert.equal((await request('operator2',path)).items.length,0);
    });
  });
  await mkdir('test-results',{recursive:true});await writeFile('test-results/dedicated-http.json',JSON.stringify({database:name,checks:passed},null,2)+'\n');
  console.log(passed.length+' dedicated HTTP and worker scenarios passed');
}finally{
  await Promise.all([api.close(),worker.close(),migration.close(),reconciler.close()]);
  if(created)await dropDisposable(name);
}

