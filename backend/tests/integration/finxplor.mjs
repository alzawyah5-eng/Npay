// Exercises the compiled controllers on loopback using synthetic sessions and transaction-local
// fixture tables in npay_local. The optional provider connection can only read routes and quotes.
import 'reflect-metadata';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {Module} from '@nestjs/common';
import {NestFactory} from '@nestjs/core';
import {accountPool,accountMigrationPlan,digest} from '../../database/accounts.mjs';
import {FinxplorReads} from '../../integrations/finxplorconnect/client.mts';
import {configuredReads} from '../../integrations/finxplorconnect/monitor.mjs';
import {AgentFinxplorController,AdminFinxplorController,AdminRateController} from '../../dist/api/src/modules/finxplor.controller.js';
import {FinxplorService} from '../../dist/api/src/modules/finxplor.service.js';
import {stagingRoutes} from '../../dist/api/src/modules/staging-routes.js';

const live=process.argv.includes('--sandbox-reads'),pool=accountPool(process.env);
const db=await pool.connect();
// npay_accounts can create objects in its own schema. Its production TEMP privilege stays revoked.
const prefix='ft_'+randomUUID().replaceAll('-','').slice(0,12)+'_';
const fixtureSql=sql=>sql.replace('npay_private.mobile_transfer_customer_ready($1,$2)','EXISTS(SELECT FROM npay_app.'+prefix+'assignments WHERE agent_id=$1 AND customer_id=$2)')
  .replace('npay_private.dashboard_wallet_draft_agents($1::uuid) scope','(SELECT agent_id AS account_id FROM npay_app.'+prefix+'assignments WHERE admin_id=$1) scope')
  .replace("npay_private.directory_codes(actor,'mobile',ARRAY[customer_])",'npay_app.'+prefix+'assignments WHERE agent_id=actor AND customer_id=customer_')
  .replace("npay_private.directory_codes(admin_,'customers',ARRAY[customer_])",'npay_app.'+prefix+'assignments WHERE admin_id=admin_ AND customer_id=customer_')
  .replace("npay_private.directory_codes($1,'customers',ARRAY[$2::uuid])",'npay_app.'+prefix+'assignments WHERE admin_id=$1 AND customer_id=$2')
  .replace(/npay_app\.(admin_delivery_recipient_visible|delivery_recipient_visible|available_delivery_recipients|saved_delivery_recipients|capture_delivery_recipient|delivery_recipient_records|delivery_simulations|accounts|sessions|top_up_requests|finxplor_sandbox_drafts|finxplor_sandbox_reviews|agent_exchange_rates|finxplor_jobs|finxplor_observations|finxplor_rate_observations)\b/g,
  (_,table)=>'npay_app.'+prefix+table).replace("source_currency text NOT NULL CHECK (source_currency = 'USD')","source_currency text NOT NULL CONSTRAINT finxplor_sandbox_drafts_source_currency_check CHECK (source_currency = 'USD')")
  .replace(/DROP CONSTRAINT (agent_exchange_rates_\w+)/g,(_,name)=>'DROP CONSTRAINT '+prefix+name)
  .replace(/\bsaved_delivery_recipients\./g,prefix+'saved_delivery_recipients.')
  .replace(/CREATE INDEX (\w+)/g,(_,name)=>'CREATE INDEX '+prefix+name);
// Keep the synthetic data inside the outer rollback transaction. Each checked-out
// connection owns its savepoint exclusively, including during concurrent HTTP calls.
let available=Promise.resolve();
const fixturePool={query:(sql,args)=>db.query(fixtureSql(sql),args),async connect(){
  const previous=available,slot=Promise.withResolvers();
  available=slot.promise;
  await previous;
  return {release:slot.resolve,async query(sql,args){
    if(sql==='BEGIN')return db.query('SAVEPOINT fixture_call');
    if(sql==='ROLLBACK')return db.query('ROLLBACK TO SAVEPOINT fixture_call; RELEASE SAVEPOINT fixture_call');
    if(sql==='COMMIT'){
      await db.query("SELECT set_config('npay.finxplor_actor','',true),set_config('npay.finxplor_account','',true),set_config('npay.directory_admin','',true)");
      return db.query('RELEASE SAVEPOINT fixture_call');
    }
      return fixturePool.query(sql,sql.includes('pg_advisory_xact_lock')&&args?.[0]?.startsWith('npay:agent-rate:')?[prefix+args[0]]:args);
  }};
}};
const methods=[['BDT','COTC','Bangladesh'],['PKR','BankAccount','Pakistan'],['INR','BankAccount','India'],['INR','UPI','India']];
const institutions={BDT:{COTC:['Janata Bank']},PKR:{BankAccount:['JazzCash','Easypaisa']},
  INR:{BankAccount:['State Bank of India'],UPI:['UPI Transactions India']}};
let app,providerCalls=0,checks=0;
const readTimes=[];
async function waitForReadBudget(count){
  const recent=readTimes.filter(t=>Date.now()-t<60000);
  const lastExpiring=recent[recent.length+count-11];
  if(lastExpiring!==undefined)await new Promise(resolve=>setTimeout(resolve,60100-(Date.now()-lastExpiring)));
}
let permittedCountries=['India','Pakistan','Bangladesh'];
const transport=async(url,init)=>{
  const path=new URL(url).pathname;
  const catalogue=path==='/api/v1/transfers/payout-routes'&&init.method==='GET';
  const discovery=path==='/api/v1/currencies'&&init.method==='GET';
  assert.ok(catalogue||discovery||(path==='/api/v1/transfers/quote'&&init.method==='POST'));
  providerCalls++;
  readTimes.push(Date.now());
  if(live)return fetch(url,init);
  if(discovery)return Response.json({success:true,data:{currencies:['USD','BDT','PKR','INR'],
    currencyPairs:['USD/BDT','USD/PKR','USD/INR'],groupedPairs:{USD:['BDT','INR','PKR']},
    permittedCurrencies:['USD','BDT','INR','PKR'],permittedCountries}});
  if(catalogue)return Response.json({success:true,data:{payoutRoutes:methods.map(([currency,method,country])=>
    ({currency,country,payoutTypes:{[method]:institutions[currency][method].map((bankName,index)=>({
      id:'test-branch-'+index,bankName,branchName:'Test branch'}))}}))}});
  const {currencyPair,amount}=JSON.parse(init.body),dest=currencyPair.split('/')[1];
  return Response.json({success:true,data:{currencyPair,sourceAmount:amount,sourceCurrency:'USD',destinationCurrency:dest,
    quotes:methods.filter(([c])=>c===dest).map(([,deliveryMethod])=>({deliveryMethod,exchangeRate:110,destinationAmount:amount*110}))}});
};
const provider=live?configuredReads(process.env,pool,transport):new FinxplorReads('offline-fixture',transport);
async function run(){
try{
  assert.ok((await accountMigrationPlan(db)).every(m=>['034_delivery_simulations.sql','035_aed_delivery_pricing.sql'].includes(m.file)));
  await db.query('BEGIN');
  await db.query("SET LOCAL lock_timeout='3s'");
  await db.query('CREATE TABLE npay_app.'+prefix+'assignments (agent_id uuid, customer_id uuid, admin_id uuid)');
  for(const name of ['finxplor_jobs','finxplor_observations','finxplor_rate_observations'])
    await db.query('CREATE TABLE '+fixtureSql('npay_app.'+name)+' (LIKE npay_app.'+name+' INCLUDING ALL)');
  for(const file of ['001_accounts.sql','005_finxplor_transfer_drafts.sql','010_finxplor_operator_scope.sql','016_agent_exchange_rates.sql','030_finxplor_draft_customer.sql','031_agent_rate_base_currency.sql','032_customer_delivery_review.sql','034_delivery_simulations.sql','035_aed_delivery_pricing.sql','038_shared_delivery_recipients.sql','039_saved_delivery_recipients.sql','040_scope_saved_recipient_writes.sql','041_delivery_recipient_edits.sql','042_admin_delivery_recipient_read.sql']){
    const sql=await readFile(new URL('../../database/accounts/'+file,import.meta.url),'utf8');
    await db.query(fixtureSql(sql));
  }
  await db.query(fixtureSql('ALTER TABLE npay_app.finxplor_sandbox_drafts ADD COLUMN quote_observation_id uuid'));
  await fixturePool.query('ALTER TABLE npay_app.accounts ADD COLUMN agent_code text');
  const session=async(role,channel)=>{
    const token=randomBytes(32).toString('base64url');
    const {rows:[actor]}=await fixturePool.query("INSERT INTO npay_app.accounts(role,name,email,password_hash) VALUES($1,'Test operator',$2,'unusable-fixture') RETURNING id",
      [role,role+'@example.invalid']);
    await fixturePool.query("INSERT INTO npay_app.sessions VALUES($1,$2,$3,now()+interval '1 hour')",[digest(token),actor.id,channel]);
    return channel==='mobile'?{Authorization:'Bearer '+token}:{Cookie:'npay_admin_session='+token};
  };
  const agent=await session('agent','mobile'),admin=await session('admin','admin');
  class FeatureTest {}
  Module({controllers:[AgentFinxplorController,AdminFinxplorController,AdminRateController],providers:[FinxplorService,
    {provide:'NPAY_ACCOUNT_POOL',useValue:fixturePool},{provide:'FINXPLOR_SANDBOX_READS',useValue:provider}]})(FeatureTest);
  app=await NestFactory.create(FeatureTest,{logger:false,abortOnError:false});
  app.use((req,res,next)=>req.path.startsWith('/v1/mobile/finxplor/simulation-quotes')
    ?stagingRoutes(req,res,next):next());
  await app.listen(0,'127.0.0.1');
  const base=(await app.getUrl())+'/v1/';
  async function call(path,status,headers={},body){
    const r=await fetch(base+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...headers},
      body:body?JSON.stringify(body):undefined});
    assert.equal(r.status,status,path);checks++;return r.json();
  }
  const mobile='mobile/finxplor/',review='admin/finxplor/drafts';
  await call(mobile+'simulation-quotes',401,{},{});
  await call(mobile+'simulation-quotes/'+randomUUID()+'/submit',403,agent,{});
  await call(mobile+'routes',401);await call(mobile+'routes',401,admin);await call(review,401,agent);
  await call(review+'/monitoring',401,agent);await call(review+'/monitoring',401);
  assert.equal((await call(review+'/monitoring',200,admin)).executionEnabled,false);
  await call(mobile+'estimates',401,{},{});await call(mobile+'estimates',401,admin,{});
  await call(mobile+'estimates',400,agent,{amountMinor:'1',fee:'0'});
  const {options,estimateOptions}=await call(mobile+'routes',200,agent);
  assert.ok(options.every(o=>['INR','BDT','PKR'].includes(o.currency)));
  if(!live){
    const sbi=options.find(o=>o.label==='State Bank of India');
    assert.ok(sbi);
    const customer=randomUUID();
    await fixturePool.query("INSERT INTO npay_app."+prefix+"assignments SELECT a.id,$1,b.id FROM npay_app.accounts a,npay_app.accounts b WHERE a.role='agent' AND b.role='admin'",[customer]);
    const path=mobile+'customers/'+customer+'/recipients';
    const body={optionId:sbi.optionId,legalName:'Fixture recipient',reference:'1234567890'};
    const first=await call(path,200,{...agent,'Idempotency-Key':randomUUID()},body);
    const editPath=path+'/'+first.id+'/edit?optionId='+sbi.optionId;
    assert.equal((await call(editPath,200,agent)).reference,body.reference);
    await call(editPath,401,admin);
    await call(editPath.replace(customer,randomUUID()),404,agent);
    const edit={...body,replacesId:first.id,legalName:'Updated fixture',reference:'9999991234'};
    const headers={...agent,'Idempotency-Key':randomUUID()};
    const updated=await call(path,200,headers,edit);
    assert.equal((await call(path,200,headers,edit)).id,updated.id);
    await call(path,409,{...agent,'Idempotency-Key':randomUUID()},edit);
    await call(editPath,404,agent);
    const directory=review+'/customers/'+customer+'/recipients';
    assert.deepEqual((await call(directory,200,admin)).items,[{id:updated.id,legalName:edit.legalName,maskedReference:'•••• 1234'}]);
    await call(directory,401,agent);
    await call(directory.replace(customer,randomUUID()),404,admin);
    assert.equal((await call(path,200,agent)).items[0].reference,undefined);
    console.log('PASS SBI edit, immutable replacement, replay, customer scope and masked dashboard read');
    if(process.argv.includes('--recipient-edit'))return;
  }
  const saved=[];
  for(const [currency,method] of methods){
    const option=options.find(o=>o.currency===currency&&o.deliveryMethod===method);
    if(live&&!option){
      const listed=estimateOptions.find(o=>o.currency===currency&&o.deliveryMethod===method);
      const request={currency,optionId:listed?.optionId??'0'.repeat(64),amountMinor:'100'};
      if(listed){
        await waitForReadBudget(1);
        const price=await call(mobile+'estimates',200,agent,request);
        assert.equal(price.pricing,'indicative');assert.equal(price.receive.currency,currency);
        assert.equal(price.fee,null);assert.equal(price.totalDebit,null);
      }
      await call(mobile+'drafts',409,{...agent,'Idempotency-Key':randomUUID()},request);
      console.log('PASS',currency,method,listed?'provider estimate available, draft blocked':'not listed, draft blocked');continue;
    }
    assert.ok(option,'No sandbox catalogue entry for '+currency+'/'+method);
    await waitForReadBudget(3);
    const headers={...agent,'Idempotency-Key':randomUUID()};
    const request={currency,optionId:option.optionId,amountMinor:'100',senderFixture:'TEST-SENDER',recipientFixture:'TEST-RECIPIENT'};
    const draft=await call(mobile+'drafts',200,headers,request);
    saved.push(currency);
    assert.equal(draft.pricing,'indicative');assert.equal(draft.receive.currency,currency);
    assert.equal(draft.fee,null);assert.equal(draft.totalDebit,null);
    const before=providerCalls;
    assert.equal((await fixturePool.query('SELECT id FROM npay_app.finxplor_sandbox_drafts WHERE id=$1',[draft.id])).rowCount,0);
    if(saved.length===1){
      // An agent cannot attach a real customer to fixture instructions, or
      // rebind a persisted draft to another customer by replaying its key.
      await call(mobile+'drafts',400,headers,{...request,customerId:randomUUID()});
      await call(mobile+'drafts',409,headers,{currency,optionId:option.optionId,amountMinor:'100',customerId:randomUUID()});
      await call(mobile+'drafts?customerId=invalid',400,agent);
      assert.deepEqual((await call(mobile+'drafts?customerId='+randomUUID(),200,agent)).drafts,[]);
      const missing=await db.query('SELECT npay_private.mobile_transfer_customer_ready($1,$2) AS ready',[randomUUID(),randomUUID()]);
      assert.equal(missing.rows[0].ready,false);
      const setActor=id=>db.query("SELECT set_config('npay.finxplor_actor',$1,true)",[id]);
      const {rows:actors}=await fixturePool.query('SELECT id,role FROM npay_app.accounts');
      const agentId=actors.find(a=>a.role==='agent').id, adminId=actors.find(a=>a.role==='admin').id;
      await db.query('SAVEPOINT confirm_operator_policy');
      await setActor(randomUUID());
      assert.equal((await fixturePool.query('SELECT id FROM npay_app.finxplor_sandbox_drafts')).rowCount,0);
      await setActor(agentId);
      assert.equal((await fixturePool.query('SELECT id FROM npay_app.finxplor_sandbox_drafts WHERE id=$1',[draft.id])).rowCount,1);
      await assert.rejects(fixturePool.query(`INSERT INTO npay_app.finxplor_sandbox_reviews(draft_id,agent_id,reviewer_id,decision)
        VALUES($1,$2,$3,'REVIEWED')`,[draft.id,agentId,adminId]),e=>e.code==='42501');
      await db.query('ROLLBACK TO SAVEPOINT confirm_operator_policy; RELEASE SAVEPOINT confirm_operator_policy');
    }
    assert.equal((await call(mobile+'drafts',200,headers,request)).id,draft.id);
    await call(mobile+'drafts',409,headers,{...request,amountMinor:'101'});
    await call(mobile+'drafts',400,headers,{...request,currency:'PHP'});
    await call(mobile+'drafts',400,headers,{...request,fee:'0'});
    await call(mobile+'drafts',400,headers,{...request,recipientFixture:'unverified'});
    await call(mobile+'drafts',409,{...agent,'Idempotency-Key':randomUUID()},{...request,optionId:'0'.repeat(64)});
    const resource=mobile+'drafts/'+draft.id;
    assert.equal((await call(resource,200,agent)).receive.amountMinor,draft.receive.amountMinor);
    await assert.rejects(app.get(FinxplorService).find(draft.id,randomUUID()),/not found/);
    const action=review+'/'+draft.id+'/review',decision=method==='UPI'?'DECLINED':'REVIEWED';
    await call(action,401,agent,{decision});await call(action,403,{...admin,Origin:'https://example.invalid'},{decision});
    await call(action,400,admin,{decision:'APPROVED'});
    assert.equal((await call(action,200,admin,{decision})).review,decision);
    await call(action,200,admin,{decision});await call(action,409,admin,{decision:decision==='DECLINED'?'REVIEWED':'DECLINED'});
    const checks=await call(resource+'/readiness',200,agent);
    assert.equal(checks.submittable,false);assert.ok(checks.blockers.includes('FIRM_PRICING_REQUIRED'));
    assert.deepEqual((await call(resource+'/submit',409,agent,{})).blockers,checks.blockers);
    assert.equal((await call(resource,200,agent)).review,decision);
    assert.equal(providerCalls,before);
    console.log('PASS',currency,method,'quote, persist, replay, scoped lookup, independent review and submission gate');
  }
  assert.equal((await call(review,200,admin)).drafts.length,saved.length);
  assert.equal((await call(mobile+'drafts',200,agent)).drafts.length,saved.length);
  assert.equal((await call(mobile+'drafts?currency=INR',200,agent)).drafts.length,saved.filter(c=>c==='INR').length);
  await call(mobile+'drafts?currency=PHP',400,agent);
  if(!live){
    await waitForReadBudget(8);
    const option=options.find(o=>o.currency==='PKR');
    const pricing='admin/finxplor/pricing', writer={...admin,Origin:'http://localhost:3000'};
    const manual={requestId:randomUUID(),currency:'PKR',source:'MANUAL',rate:'113.125',minutes:60,expectedRevision:0};
    await call(pricing,401,agent,manual);await call(pricing,403,admin,manual);
    const directory=(await call(pricing,200,admin)).pairs;
    await call(mobile+'estimates',409,agent,{sourceCurrency:'AED',currency:'PKR',optionId:option.optionId,amountMinor:'10000'});
    assert.deepEqual(directory.map(p=>p.baseCurrency+'/'+p.currency).sort(),
      ['AED/BDT','AED/INR','AED/PKR','AED/PHP','USD/BDT','USD/INR','USD/PKR'].sort());
    for(const currency of ['INR','PKR','PHP','BDT']){
      const aed={...manual,currency,baseCurrency:'AED',rate:'20.123456789012345678',requestId:randomUUID()};
      const publication=await call(pricing,200,writer,aed);
      assert.equal(publication.rate,aed.rate);
      assert.equal((await call(pricing,200,writer,aed)).id,publication.id);
      await call(pricing,409,writer,{...aed,requestId:randomUUID()});
    }
    const aedRates=await call(mobile+'pricing?baseCurrency=AED',200,agent);
    assert.equal(aedRates.rates.length,4);
    for(const [currency,method] of methods){
      const route=options.find(o=>o.currency===currency&&o.deliveryMethod===method);
      const agentRateId=aedRates.rates.find(r=>r.currency===currency).id;
      const estimate=await call(mobile+'estimates',200,agent,{sourceCurrency:'AED',currency,optionId:route.optionId,amountMinor:'10000',agentRateId});
      assert.deepEqual(estimate.fee,{currency:'AED',amountMinor:'500'});
      assert.deepEqual(estimate.totalDebit,{currency:'AED',amountMinor:'10500'});
      assert.deepEqual(estimate.receive,{currency,amountMinor:'201235'});
    }
    assert.ok(aedRates.rates.every(r=>r.baseCurrency==='AED'));
    await call(pricing,200,writer,{currency:'PHP',baseCurrency:'AED',source:'WITHDRAWN',expectedRevision:1,requestId:randomUUID()});
    assert.ok(!(await call(mobile+'pricing?baseCurrency=AED',200,agent)).rates.some(r=>r.currency==='PHP'));
    await call(pricing,400,writer,{...manual,baseCurrency:'AED',source:'PROVIDER'});
    await call(pricing,400,writer,{...manual,currency:'PHP'});
    await call(mobile+'pricing?baseCurrency=XXX',400,agent);
    await call(pricing,400,writer,{...manual,rate:'1e3'});
    await call(pricing,400,writer,{...manual,rate:'1000000.1'});
    const published=await call(pricing,200,writer,manual);
    assert.equal(published.id,manual.requestId);assert.equal(published.rate,'113.125');
    assert.equal((await call(pricing,200,writer,manual)).revision,1);
    await call(pricing,409,writer,{...manual,rate:'115'});
    await call(pricing,409,writer,{...manual,requestId:randomUUID()});
    assert.equal((await call(mobile+'pricing',200,agent)).rates[0].id,published.id);
    const sandbox='9bce915a-7c7c-4d12-b527-5536e4000001';
    const {rows:[job]}=await fixturePool.query("INSERT INTO npay_app.finxplor_jobs(account_id,kind,subject) VALUES($1,'rate','USD/INR') RETURNING id",[sandbox]);
    async function observe(code,expires){
      const {rows:[e]}=await fixturePool.query(`INSERT INTO npay_app.finxplor_observations(account_id,job_id,lease,outcome,code,digest,details)
        VALUES($1,$2,gen_random_uuid(),$3,$4,$5,'{}') RETURNING id`,[sandbox,job.id,code==='OBSERVED'?'OBSERVED':'ALERT',code,Buffer.alloc(32)]);
      await fixturePool.query(`INSERT INTO npay_app.finxplor_rate_observations VALUES($1,$2,'USD/INR',83.125,83,84,1,
        statement_timestamp()-interval '2 hours',$3::timestamptz)`,[e.id,sandbox,expires]);
      return e.id;
    }
    const providerCommand=(observationId)=>({requestId:randomUUID(),source:'PROVIDER',observationId,currency:'INR',expectedRevision:0,minutes:60});
    const unknown=await observe('RATE_EXPIRY_UNKNOWN',null);
    await call(pricing,409,writer,providerCommand(unknown));
    const expired=await observe('OBSERVED',new Date(Date.now()-60000));
    await call(pricing,409,writer,providerCommand(expired));
    const end=new Date(Date.now()+120000),fresh=await observe('OBSERVED',end);
    await call(pricing,409,writer,providerCommand(unknown));
    await call(pricing,400,writer,{...providerCommand(fresh),rate:'999'});
    const publishedProvider=await call(pricing,200,writer,providerCommand(fresh));
    assert.equal(publishedProvider.rate,'83.125');assert.ok(Date.parse(publishedProvider.expiresAt)<=end.valueOf());
    assert.ok((await call(mobile+'pricing',200,agent)).rates.some(p=>p.id===publishedProvider.id&&p.source==='PROVIDER'));
    console.log('PASS provider observation provenance, expiry, freshness and server-derived rate');
    const request={currency:'PKR',optionId:option.optionId,amountMinor:'200'};
    const headers={...agent,'Idempotency-Key':randomUUID()};
    await waitForReadBudget(6);
    const [first,second]=await Promise.all([call(mobile+'drafts',200,headers,request),call(mobile+'drafts',200,headers,request)]);
    assert.equal(first.id,second.id);
    assert.equal(first.agentPrice.receive.amountMinor,'22625');
    const withdraw={source:'WITHDRAWN',currency:'PKR',expectedRevision:1,requestId:randomUUID()};
    await call(pricing,200,writer,withdraw);
    assert.ok(!(await call(mobile+'pricing',200,agent)).rates.some(p=>p.currency==='PKR'));
    assert.equal((await call(mobile+'drafts/'+first.id,200,agent)).agentPrice.rate,'113.125');
    await waitForReadBudget(3);
    await call(mobile+'estimates',409,agent,{...request,agentRateId:published.id});
    console.log('PASS admin publication, agent pricing, immutable draft price, replay, stale revision and withdrawal');
    assert.equal((await call(mobile+'drafts?currency=PKR',200,agent)).drafts.length,2);
    permittedCountries=['India'];
    await waitForReadBudget(2);
    await call(mobile+'drafts',409,{...agent,'Idempotency-Key':randomUUID()},request);
    assert.equal((await call(mobile+'drafts?currency=PKR',200,agent)).drafts.length,2);
    const restricted=await call(mobile+'routes',200,agent);
    assert.ok(!restricted.options.some(o=>o.currency==='PKR'));
    assert.ok(restricted.estimateOptions.some(o=>o.optionId===request.optionId));
    await waitForReadBudget(1);
    const estimate=await call(mobile+'estimates',200,agent,request);
    assert.equal(estimate.receive.amountMinor,'22000');assert.equal(estimate.totalDebit,null);
    await call(mobile+'estimates',409,agent,{...request,currency:'BDT'});
    assert.equal((await call(mobile+'drafts?currency=PKR',200,agent)).drafts.length,2);
    const customerId=randomUUID();
    await fixturePool.query('INSERT INTO npay_app.'+prefix+'assignments SELECT a.id,$1,b.id FROM npay_app.accounts a,npay_app.accounts b WHERE a.role=\'agent\' AND b.role=\'admin\' LIMIT 1',[customerId]);
    const instruction={...request,customerId,recipient:{legalName:'Fixture Recipient',reference:'1234567890',
      purpose:'Family support',deliveryMethod:'BankAccount',receiveMinor:estimate.receive.amountMinor}};
    const h={...agent,'Idempotency-Key':randomUUID()};
    await waitForReadBudget(3);
    const delivery=await call(mobile+'delivery-requests',200,h,instruction);
    assert.equal(delivery.recipientRecorded,true);
    assert.equal((await call(mobile+'delivery-requests',200,h,instruction)).id,delivery.id);
    await call(mobile+'delivery-requests',409,h,{...instruction,recipient:{...instruction.recipient,purpose:'Changed'}});
    const details=review+'/'+delivery.id+'/recipient';
    await call(details,401,agent);
    assert.deepEqual(await call(details,200,admin),{legalName:'Fixture Recipient',maskedReference:'•••• 7890',purpose:'Family support'});
    const recipients=mobile+'customers/'+customerId+'/recipients?optionId='+request.optionId;
    const savedRecipient=(await call(recipients,200,agent)).items[0];
    assert.deepEqual(savedRecipient,{id:delivery.id,customerId,optionId:request.optionId,legalName:'Fixture Recipient',maskedReference:'•••• 7890'});
    await call(recipients.replace(customerId,randomUUID()),404,agent);
    await call(mobile+'delivery-requests',404,h,{...instruction,recipient:{savedRecipient:randomUUID(),deliveryMethod:'BankAccount',purpose:'Family support',receiveMinor:estimate.receive.amountMinor}});
    assert.equal((await call(mobile+'delivery-requests',200,h,{...instruction,recipient:{savedRecipient:delivery.id,deliveryMethod:'BankAccount',purpose:'Family support',receiveMinor:estimate.receive.amountMinor}})).id,delivery.id);
    assert.equal((await call(review+'/'+delivery.id+'/review',200,admin,{decision:'REVIEWED'})).review,'REVIEWED');
    await waitForReadBudget(3);
    const simHeaders={...agent,'Idempotency-Key':randomUUID()};
    const aedRateId=aedRates.rates.find(r=>r.currency==='PKR').id;
    const aedRequest={...request,sourceCurrency:'AED',agentRateId:aedRateId};
    const aedEstimate=await call(mobile+'estimates',200,agent,aedRequest);
    assert.deepEqual(aedEstimate.source,{currency:'AED',amountMinor:'200'});
    assert.deepEqual(aedEstimate.receive,{currency:'PKR',amountMinor:'4025'});
    assert.deepEqual(aedEstimate.fee,{currency:'AED',amountMinor:'500'});
    assert.deepEqual(aedEstimate.totalDebit,{currency:'AED',amountMinor:'700'});
    await call(mobile+'estimates',409,agent,{...aedRequest,agentRateId:published.id});
    const aedInstruction={...instruction,...aedRequest,recipient:{...instruction.recipient,receiveMinor:aedEstimate.receive.amountMinor}};
    await call(mobile+'simulation-quotes',400,simHeaders,instruction);
    const quoted=await call(mobile+'simulation-quotes',200,simHeaders,aedInstruction);
    assert.deepEqual(quoted.simulation.fee,aedEstimate.fee);
    assert.deepEqual(quoted.simulation.total,aedEstimate.totalDebit);
    assert.deepEqual(quoted.source,aedEstimate.source);
    assert.equal(quoted.simulation.stage,'QUOTED');
    assert.equal((await call(mobile+'simulation-quotes',200,simHeaders,aedInstruction)).id,quoted.id);
    const step=mobile+'simulation-quotes/'+quoted.id+'/steps';
    const resume=await call(mobile+'simulation-quotes/'+quoted.id,200,agent);
    assert.deepEqual(resume.beneficiary,{legalName:'Fixture Recipient',maskedReference:'•••• 7890',purpose:'Family support'});
    await call(mobile+'simulation-quotes/'+delivery.id,404,agent);
    await call(step,401,admin,{stage:'CONSENT_SIMULATED'});
    await call(step,409,agent,{stage:'SIMULATION_COMPLETE'});
    const expire=async(value)=>{
      await fixturePool.query("SELECT set_config('npay.finxplor_actor',(SELECT id::text FROM npay_app.accounts WHERE role='agent' LIMIT 1),true)");
      await fixturePool.query('UPDATE npay_app.delivery_simulations SET expires_at=$2 WHERE draft_id=$1',[quoted.id,value]);
    };
    await expire(new Date(Date.now()-1000));
    await call(step,409,agent,{stage:'CONSENT_SIMULATED'});
    await expire(quoted.simulation.expiresAt);
    const consent=await call(step,200,agent,{stage:'CONSENT_SIMULATED'});
    assert.equal((await call(step,200,agent,{stage:'CONSENT_SIMULATED'})).simulation.consentAt,consent.simulation.consentAt);
    await call(step,200,agent,{stage:'PAYMENT_SIMULATED'});
    const confirmed=await call(step,200,agent,{stage:'SIMULATION_COMPLETE'});
    assert.ok(confirmed.simulation.confirmedAt);
    const adminDrafts=(await call(review,200,admin)).drafts;
    const adminQuote=adminDrafts.find(d=>d.id===quoted.id);
    assert.equal(adminQuote.simulation.confirmedAt,confirmed.simulation.confirmedAt);
    assert.deepEqual(adminQuote.simulation.total,aedEstimate.totalDebit);
    assert.equal(adminDrafts.find(d=>d.id===delivery.id).source.currency,'USD');
    await call(mobile+'drafts/'+quoted.id+'/submit',409,agent,{});
    const blocked=await call(mobile+'drafts/'+delivery.id+'/submit',409,agent,{});
    assert.ok(blocked.blockers.includes('CUSTOMER_PAYOUT_UNAVAILABLE'));
    for(const option of options){
      await waitForReadBudget(4);
      const fields={optionId:option.optionId,currency:option.currency,sourceCurrency:'AED',amountMinor:'10000',
        agentRateId:aedRates.rates.find(r=>r.currency===option.currency).id};
      const estimate=await call(mobile+'estimates',200,agent,fields);
      const recipient={legalName:'Fixture Recipient',reference:option.deliveryMethod==='UPI'?'demo@upi':'1234567890',
        purpose:'Education',deliveryMethod:option.deliveryMethod,receiveMinor:estimate.receive.amountMinor};
      const quote=await call(mobile+'simulation-quotes',200,{...agent,'Idempotency-Key':randomUUID()},{...fields,customerId,recipient});
      assert.equal(quote.institution,option.label);
      for(const stage of ['CONSENT_SIMULATED','PAYMENT_SIMULATED','SIMULATION_COMPLETE']){
        const result=await call(mobile+'simulation-quotes/'+quote.id+'/steps',200,agent,{stage});
        assert.equal(result.simulation.stage,stage);
      }
      const recorded=(await call(review,200,admin)).drafts.find(d=>d.id===quote.id);
      assert.equal(recorded.simulation.stage,'SIMULATION_COMPLETE');
      assert.equal(recorded.simulation.total.amountMinor,'10500');
      assert.deepEqual(recorded.receive,estimate.receive);
      console.log('PASS',option.label,'AED quote through confirmation and admin lookup');
    }
  }
  console.log(checks,'HTTP checks passed;',providerCalls,live?'authenticated sandbox reads':'fixture reads');
}finally{
  try{await app?.close();}finally{
    try{await db.query('ROLLBACK');assert.equal((await db.query('SELECT to_regclass($1) AS t',[fixtureSql('npay_app.finxplor_sandbox_drafts')])).rows[0].t,null);}
    finally{db.release();await pool.end();}
  }
}
}
await run();
