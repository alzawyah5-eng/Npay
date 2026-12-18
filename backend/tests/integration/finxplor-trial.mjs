// All external responses are synthetic. Independent PostgreSQL connections exercise real commits and locks.
// Test-owned table and function names are unique to this invocation of the suite in npay_local.
import 'reflect-metadata';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,generateKeyPairSync,sign} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {Module} from '@nestjs/common';
import {NestFactory} from '@nestjs/core';
import {accountPool,accountMigrationPlan,digest} from '../../database/accounts.mjs';
import {createTrialWorkflow} from '../../dist/integrations/finxplorconnect/trial.mjs';
import {trialEvidence,hash} from '../../dist/integrations/finxplorconnect/trial-qualification.mjs';
import {AgentFinxplorController,AdminFinxplorController,AdminRateController} from '../../dist/api/src/modules/finxplor.controller.js';
import {FinxplorService} from '../../dist/api/src/modules/finxplor.service.js';

const db=accountPool(process.env),prefix='trial_'+randomBytes(6).toString('hex')+'_';
const tables=['delivery_simulations','finxplor_trial_events','finxplor_trial_orders','finxplor_sandbox_reviews','finxplor_sandbox_drafts','agent_exchange_rates','finxplor_rate_observations','sessions','top_up_requests','accounts'];
const match=new RegExp('npay_app\\.('+[...tables,'guard_trial_transition'].join('|')+')\\b','g');
const isolate=sql=>sql.replace(match,(_,name)=>'npay_app.'+prefix+name)
  .replace("source_currency text NOT NULL CHECK (source_currency = 'USD')","source_currency text NOT NULL CONSTRAINT finxplor_sandbox_drafts_source_currency_check CHECK (source_currency = 'USD')")
  .replace(/DROP CONSTRAINT (agent_exchange_rates_\w+)/g,(_,name)=>'DROP CONSTRAINT '+prefix+name)
  .replace(/CREATE (UNIQUE )?INDEX (\w+)/g,(_,unique,name)=>'CREATE '+(unique??'')+'INDEX '+prefix+name);
const pool={query:(sql,args)=>db.query(isolate(sql),args),async connect(){
  const c=await db.connect();return {release:()=>c.release(),query:(sql,args)=>c.query(isolate(sql),
    sql.includes('pg_advisory_xact_lock')&&args?.[0]?.startsWith('npay:agent-rate:')?[prefix+args[0]]:args)};
}};
const keys=generateKeyPairSync('ed25519');
const env={NPAY_ENV:'local',FINXPLOR_EXECUTION_ENABLED:'true',FINXPLOR_SANDBOX_API_KEY:'offline-'+randomUUID(),
  FINXPLOR_TRIAL_AUTHORITY_SPKI:keys.publicKey.export({format:'der',type:'spki'}).toString('base64')};
const origin='https://sandbox.finxplorconnect.com';
const routes=[['BDT','COTC','BD','BGD'],['PKR','BankAccount','PK','PAK'],['INR','BankAccount','IN','IND'],['INR','UPI','IN','IND']]
  .map(([currency,deliveryMethod,iso2,iso3])=>({currency,deliveryMethod,iso2,iso3,optionId:hash(currency+deliveryMethod),label:'Test institution',branch:''}));
const sender={firstName:'Test',lastName:'Sender',email:'sender@example.invalid',phone:'0000001',phoneCode:'+999',dateOfBirth:'2000-01-01',
  address:'Test street',city:'Test city',state:'Test state',postcode:'00000',country:'United Arab Emirates',countryCodeIso2:'AE',countryCodeIso3:'ARE',
  idType:'fixture',idNumber:'TEST-ID',idIssueDate:'2025-01-01',idExpiryDate:'2035-01-01'};
const cases=routes.map(r=>({...r,senderRef:'TEST-SENDER',recipientRef:'TEST-RECIPIENT',sender,remittancePurpose:'Education',
  beneficiary:{firstName:'Test',lastName:'Recipient',phone:'0000002',phoneCode:'+999',accountNumber:'TEST-ACCOUNT',bankName:r.label,
    address:'Test street',city:'Test city',country:'Test',countryCodeIso2:r.iso2,countryCodeIso3:r.iso3}}));
const notes=new Map(),providerOrders=new Map(),requests=[];
const mode={destinations:true,available:'5000',rate:'CURRENT',fixtures:true,reply:'normal',detail:'Completed'};
const money=amountMinor=>({currency:'USD',amountMinor});
const reads={
  async merchantTransferOptions(){return mode.destinations?routes:[];},
  async merchantCatalogue(){return {options:await this.merchantTransferOptions(),estimateOptions:[]};},
  async exchangeRate(){return {validity:mode.rate,observedAt:new Date().toISOString(),validUntil:new Date(Date.now()+300000).toISOString()};},
  async wallet(){return {currency:'USD',status:'active',available:money(mode.available),balance:money('5000'),
    limits:{daily:money('5000'),monthly:money('5000'),perTransaction:null}};},
  async quote(source,currency){return {methods:routes.filter(o=>o.currency===currency).map(o=>({deliveryMethod:o.deliveryMethod,
    receive:{currency,amountMinor:'10000'},exchangeRate:'100'}))};}
};
const deps={reads,reserveSlot:async()=>{},loadFixtures:async()=>({environment:'sandbox',synthetic:true,cases:mode.fixtures?cases:[]}),
  loadEnvelope:async(id,type)=>notes.get(id+type),transport:async(url,req)=>{
    assert.equal(url.origin,origin);assert.equal(req.headers['x-api-key'],env.FINXPLOR_SANDBOX_API_KEY);
    assert.equal(req.redirect,'error');assert.equal(req.credentials,'omit');
    if(req.method==='POST'){
      assert.equal(url.pathname,'/api/v1/transfers');
      const b=JSON.parse(req.body),ref='TEST-'+randomUUID();assert.ok(!requests.includes(b.idempotencyKey));requests.push(b.idempotencyKey);
      const row={transactionId:ref,status:'Processing',sender:{id:'test-s'},beneficiary:{id:'test-b'},
        quote:{currencyPair:b.currencyPair,exchangeRate:100,sourceAmount:1,destinationAmount:100,transactionFee:0.1,totalClientPays:1.1},
        wallet:{previousBalance:50,currentBalance:48.9}};
      providerOrders.set(b.idempotencyKey,row);
      if(mode.reply==='timeout')throw new DOMException('Test timeout','TimeoutError');
      if(mode.reply==='incomplete')return Response.json({success:true,resourceId:ref,data:{transactionId:ref,status:'Processing'}});
      return Response.json({success:true,resourceId:ref,data:row});
    }
    assert.equal(req.method,'GET');const ref=url.pathname.split('/').at(-1);
    const row=[...providerOrders.values()].find(o=>o.transactionId===ref);assert.ok(row,'original provider reference required');
    if(mode.detail==='SYS_001')return Response.json({success:false,code:'SYS_001'},{status:500});
    const detail=structuredClone(row);detail.status=mode.detail==='Failed'?'Failed':'Completed';
    if(mode.detail==='Failed')detail.wallet.currentBalance=detail.wallet.previousBalance;
    if(mode.detail==='mismatch')detail.quote.transactionFee=0.2;
    if(mode.detail==='party')detail.beneficiary.id='different';
    return Response.json({success:true,data:{transaction:detail}});
  }};
const workflow=()=>createTrialWorkflow(pool,env,deps);
const evidence=trialEvidence(env,deps);
function attest(t,type){
  const bytes=Buffer.from(JSON.stringify(t));
  notes.set(t.draftId+type,{payload:bytes.toString('base64'),signature:sign(null,bytes,keys.privateKey).toString('base64')});
  return hash(bytes);
}
let app,created=false,count=0,groups=0;
function pass(name){console.log('PASS',name);groups++;}
async function setup(){
  const c=await db.connect();
  try{
    assert.deepEqual((await c.query('SELECT current_database() AS db,current_user AS role')).rows[0],{db:'npay_local',role:'npay_accounts'});
    assert.deepEqual(await accountMigrationPlan(c),[]);
    await c.query('BEGIN');
    await c.query(isolate('CREATE TABLE npay_app.finxplor_rate_observations(observation_id uuid PRIMARY KEY)'));
    for(const name of ['001_accounts.sql','005_finxplor_transfer_drafts.sql','010_finxplor_operator_scope.sql','012_finxplor_trial_execution.sql','016_agent_exchange_rates.sql','030_finxplor_draft_customer.sql','031_agent_rate_base_currency.sql','032_customer_delivery_review.sql','034_delivery_simulations.sql','035_aed_delivery_pricing.sql'])
      await c.query(isolate(await readFile(new URL('../../database/accounts/'+name,import.meta.url),'utf8')));
    await c.query(isolate('ALTER TABLE npay_app.accounts ADD COLUMN agent_code text'));
    await c.query(isolate('ALTER TABLE npay_app.finxplor_sandbox_drafts ADD COLUMN quote_observation_id uuid'));
    await c.query('COMMIT');created=true;
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
async function operator(role){
  const {rows:[a]}=await pool.query("INSERT INTO npay_app.accounts(role,name,email,password_hash) VALUES($1,'Test operator',$2,'unusable') RETURNING id",[role,role+'@example.invalid']);
  const token=randomBytes(32).toString('base64url'),mobile=role==='agent';
  await pool.query("INSERT INTO npay_app.sessions VALUES($1,$2,$3,now()+interval '10 minutes')",[digest(token),a.id,mobile?'mobile':'admin']);
  return {id:a.id,headers:mobile?{Authorization:'Bearer '+token}:{Cookie:'npay_admin_session='+token}};
}
async function workerSQL(sql,params=[]){
  const c=await pool.connect();
  try{await c.query('BEGIN');await c.query("SELECT set_config('npay.finxplor_account','9bce915a-7c7c-4d12-b527-5536e4000001',true)");
    const r=await c.query(sql,params);await c.query('COMMIT');return r;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
const due=id=>workerSQL('UPDATE npay_app.finxplor_trial_orders SET due_at=now() WHERE draft_id=$1',[id]);
const events=async id=>(await workerSQL('SELECT kind,usd_minor FROM npay_app.finxplor_trial_events WHERE draft_id=$1 ORDER BY recorded_at,id',[id])).rows;
try{
  await setup();
  const agent=await operator('agent'),admin=await operator('admin');
  class FixtureModule {}
  Module({controllers:[AgentFinxplorController,AdminFinxplorController,AdminRateController],providers:[FinxplorService,
    {provide:'NPAY_ACCOUNT_POOL',useValue:pool},{provide:'FINXPLOR_SANDBOX_READS',useValue:reads},{provide:'FINXPLOR_TRIAL',useValue:workflow()}]})(FixtureModule);
  app=await NestFactory.create(FixtureModule,{logger:false,abortOnError:false});await app.listen(0,'127.0.0.1');
  const base=await app.getUrl();
  async function http(path,actor,body,expected=200,key){
    const r=await fetch(base+'/v1/'+path,{method:body?'POST':'GET',headers:{...actor?.headers,'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},body:body?JSON.stringify(body):undefined});
    const result=await r.json();assert.equal(r.status,expected,path+' '+JSON.stringify(result));count++;return result;
  }
  const mobile='mobile/finxplor/drafts',administrator='admin/finxplor/drafts/';
  async function draft(r){
    const d=await http(mobile,agent,{currency:r.currency,optionId:r.optionId,amountMinor:'100',senderFixture:'TEST-SENDER',recipientFixture:'TEST-RECIPIENT'},200,randomUUID());
    const bound={id:d.id,agent_id:agent.id,sender_fixture:'TEST-SENDER',recipient_fixture:'TEST-RECIPIENT',option_id:r.optionId,
      receive_currency:r.currency,delivery_method:r.deliveryMethod,institution:r.label,source_minor:'100'};
    const wire=await evidence.prepare(bound);
    const t={purpose:'npay-finxplor-terms-v1',origin,draftId:d.id,accountDigest:evidence.account,agentId:agent.id,checkerId:admin.id,
      bodyDigest:wire.bodyDigest,optionId:r.optionId,currency:r.currency,sourceMinor:'100',receiveMinor:'10000',rate:'100',
      feeMinor:'10',debitMinor:'110',maxDebitMinor:'115',expiresAt:new Date(Date.now()+300000).toISOString(),
      senderDigest:hash('test-s'),beneficiaryDigest:hash('test-b'),fundingRef:hash(randomUUID())};
    for(const field of ['destinationEvidence','providerGuarantee','fixtureEvidence','paymentConsentEvidence','complianceEvidence','operatorMfaEvidence','recoveryEvidence','walletSemanticsEvidence','settlementEvidence'])t[field]=hash('synthetic '+field);
    const termsDigest=attest(t,'terms'),id=d.id;
    return {id,t,termsDigest,check:()=>http(mobile+'/'+id+'/readiness',agent),submit:(status=200,terms=termsDigest)=>http(mobile+'/'+id+'/submit',agent,{termsDigest:terms},status,id),
      decide:(decision='APPROVE',status=200)=>http(administrator+id+'/trial',admin,{termsDigest,decision},status),
      get:async()=>(await http(administrator+id+'/trial',admin)).trial};
  }
  await http(mobile,null,undefined,401);
  for(const r of routes){
    const d=await draft(r);assert.equal((await d.check()).submittable,true);
    const binding=await http(administrator+d.id+'/binding',admin);
    assert.equal(binding.bodyDigest,d.t.bodyDigest);assert.equal(binding.checkerId,admin.id);
    if(r===routes[0]){
      const saved=notes.get(d.id+'terms');notes.set(d.id+'terms',{...saved,signature:Buffer.alloc(64).toString('base64')});
      assert.deepEqual((await d.check()).blockers,['INVALID_TRIAL_SIGNATURE']);notes.set(d.id+'terms',saved);
      attest({...d.t,maxDebitMinor:'109'},'terms');assert.deepEqual((await d.check()).blockers,['FIRM_PRICING_REQUIRED']);
      attest({...d.t,expiresAt:new Date(Date.now()-1000).toISOString()},'terms');assert.deepEqual((await d.check()).blockers,['TRIAL_TERMS_EXPIRED']);
      attest({...d.t,bodyDigest:hash('changed wire payload')},'terms');assert.deepEqual((await d.check()).blockers,['TRIAL_BINDING_MISMATCH']);
      notes.set(d.id+'terms',saved);
      mode.fixtures=false;assert.deepEqual((await d.check()).blockers,['MATCHING_FIXTURE_REQUIRED']);mode.fixtures=true;
    }
    const [one,two]=await Promise.all([d.submit(),d.submit()]);assert.equal(one.state,'AWAITING_CHECKER');assert.deepEqual(one,two);
    await d.submit(409,hash('changed'));
    await http(administrator+d.id+'/trial',agent,{termsDigest:d.termsDigest,decision:'APPROVE'},401);
    await assert.rejects(workflow().decide(d.id,agent.id,d.termsDigest,'APPROVE'),/INDEPENDENT_CHECKER_REQUIRED/);
    if(r===routes[0]){
      mode.destinations=false;await d.decide('APPROVE',409);mode.destinations=true;
      mode.available='-1163';await d.decide('APPROVE',409);mode.available='5000';
      mode.rate='EXPIRED';await d.decide('APPROVE',409);mode.rate='CURRENT';
    }
    const approved=await Promise.all([d.decide(),d.decide()]);assert.ok(approved.every(a=>a.state==='QUEUED'));
    if(r===routes[0]){
      const other=await draft(r);await other.submit();await other.decide('APPROVE',409);await other.decide('DECLINE');
      mode.destinations=false;assert.equal(await workflow().runOnce(),'QUEUED');assert.equal(requests.length,0);mode.destinations=true;await due(d.id);
    }
    const result=await Promise.all([workflow().runOnce(),workflow().runOnce()]);assert.ok(result.includes('PROCESSING'));assert.ok(result.includes(null));
    const ref=(await d.get()).providerReference;
    mode.detail='SYS_001';await due(d.id);assert.equal(await workflow().runOnce(),'PROCESSING');
    assert.equal((await d.get()).lastCode,'SYS_001');
    mode.detail='Completed';await due(d.id);assert.equal(await workflow().runOnce(),'COMPLETED');
    const final=(await d.check()).trial;assert.equal(final.providerReference,ref);assert.deepEqual([final.actual.fee.amountMinor,final.actual.totalDebit.amountMinor,final.actual.receive.amountMinor],['10','110','10000']);
    assert.equal(final.actual.walletDebit.amountMinor,'110');assert.equal('previous' in final.actual,false);
    const audit=await events(d.id);for(const kind of ['REQUESTED','RESERVED','DISPATCH_CLAIM','CONSUMED'])assert.equal(audit.filter(e=>e.kind===kind).length,1);
    assert.equal((await d.submit()).state,'COMPLETED');assert.equal(await workflow().runOnce(),null);
    await assert.rejects(workerSQL("UPDATE npay_app.finxplor_trial_orders SET state='QUEUED' WHERE draft_id=$1",[d.id]),/Invalid trial transition/);
    await assert.rejects(workerSQL('UPDATE npay_app.finxplor_trial_orders SET debit_minor=1 WHERE draft_id=$1',[d.id]));
    pass(r.currency+' '+r.deliveryMethod+' agent to checker to competing workers, independent status and exact reconciliation');
  }
  {
    const d=await draft(routes[0]);await d.submit();await d.decide();mode.reply='incomplete';
    assert.equal(await workflow().runOnce(),'OUTCOME_UNKNOWN');assert.equal((await d.get()).providerReference,providerOrders.get(d.id).transactionId);
    mode.detail='SYS_001';await workerSQL('UPDATE npay_app.finxplor_trial_orders SET polls=24,due_at=now() WHERE draft_id=$1',[d.id]);
    assert.equal(await workflow().runOnce(),'MANUAL_REVIEW');
    await http(administrator+d.id+'/trial',admin,{decision:'RECHECK'});
    mode.detail='Completed';assert.equal(await workflow().runOnce(),'COMPLETED');
    assert.equal(requests.filter(id=>id===d.id).length,1);pass('Incomplete acknowledgement, exhausted status retries and checker-initiated read-only recovery');
  }
  for(const scenario of ['recovered','failure','mismatch']){
    const d=await draft(routes[0]);await d.submit();await d.decide();mode.reply='timeout';
    assert.equal(await workflow().runOnce(),'OUTCOME_UNKNOWN');assert.equal((await d.get()).providerReference,null);
    await due(d.id);assert.equal(await workflow().runOnce(),'OUTCOME_UNKNOWN');assert.equal((await d.get()).lastCode,'ORIGINAL_REFERENCE_REQUIRED');
    const ref=providerOrders.get(d.id).transactionId;
    attest({purpose:'npay-finxplor-recovery-v1',origin,draftId:d.id,accountDigest:evidence.account,bodyDigest:d.t.bodyDigest,
      termsDigest:d.termsDigest,providerEvidence:hash('synthetic original key mapping'),providerRef:ref,
      noDebit:scenario==='failure',noPayout:scenario==='failure',...(scenario==='failure'?{}:{walletMinor:{previousBalance:'5000',currentBalance:'4890'}})},'recovery');
    mode.detail={recovered:'Completed',failure:'Failed',mismatch:'mismatch'}[scenario];await due(d.id);
    assert.equal(await workflow().runOnce(),{recovered:'COMPLETED',failure:'FAILED',mismatch:'MANUAL_REVIEW'}[scenario]);
    const a=await events(d.id);assert.equal(requests.filter(x=>x===d.id).length,1);
    assert.equal(a.filter(e=>e.kind==='RELEASED').length,scenario==='failure'?1:0);
    assert.equal(a.filter(e=>e.kind==='CONSUMED').length,scenario==='recovered'?1:0);
    pass('Lost create response, original-reference recovery and '+scenario);
  }
  const publish=()=>fetch(base+'/v1/admin/finxplor/pricing',{method:'POST',headers:{...admin.headers,Origin:'http://localhost:3000','Content-Type':'application/json'},
    body:JSON.stringify({currency:'BDT',rate:'102.05',source:'MANUAL',expectedRevision:0,requestId:randomUUID(),minutes:60})});
  const concurrent=await Promise.all([publish(),publish()]);
  assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,409]);
  const mismatch=await draft(routes[0]);
  assert.deepEqual((await mismatch.check()).blockers,['PUBLISHED_RATE_TERMS_MISMATCH']);
  await mismatch.submit(409);
  assert.equal(requests.length,8);
  pass('Competing publications, independent firm terms mismatch and no transfer submission');
  console.log(groups+' end-to-end scenarios, '+count+' authenticated/authorization HTTP checks, '+requests.length+' synthetic creates.');
}finally{
  try{await app?.close();if(created){
    assert.match(prefix,/^trial_[a-f0-9]{12}_$/);
    const c=await db.connect();
    try{await c.query('BEGIN');await c.query('SET LOCAL lock_timeout=\'3s\'');
      for(const name of tables)await c.query('DROP TABLE npay_app.'+prefix+name);
      await c.query('DROP FUNCTION npay_app.'+prefix+'guard_trial_transition()');await c.query('COMMIT');
    }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  }}finally{await db.end();}
}
