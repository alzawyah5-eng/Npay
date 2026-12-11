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

const live=process.argv.includes('--sandbox-reads'),pool=accountPool(process.env);
const db=await pool.connect();
// npay_accounts can create objects in its own schema. Its production TEMP privilege stays revoked.
const prefix='ft_'+randomUUID().replaceAll('-','').slice(0,12)+'_';
const fixtureSql=sql=>sql.replace(/npay_app\.(accounts|sessions|top_up_requests|finxplor_sandbox_drafts|finxplor_sandbox_reviews|agent_exchange_rates|finxplor_jobs|finxplor_observations|finxplor_rate_observations)\b/g,
  (_,table)=>'npay_app.'+prefix+table).replace(/CREATE INDEX (\w+)/g,(_,name)=>'CREATE INDEX '+prefix+name);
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
      await db.query("SELECT set_config('npay.finxplor_actor','',true),set_config('npay.finxplor_account','',true)");
      return db.query('RELEASE SAVEPOINT fixture_call');
    }
      return fixturePool.query(sql,sql.includes('pg_advisory_xact_lock')&&args?.[0]?.startsWith('npay:agent-rate:')?[prefix+args[0]]:args);
  }};
}};
const methods=[['BDT','COTC','Bangladesh'],['PKR','BankAccount','Pakistan'],['INR','BankAccount','India'],['INR','UPI','India']];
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
    ({currency,country,payoutTypes:{[method]:[{id:'test-branch',bankName:'Test institution',branchName:'Test branch'}]}}))}});
  const {currencyPair,amount}=JSON.parse(init.body),dest=currencyPair.split('/')[1];
  return Response.json({success:true,data:{currencyPair,sourceAmount:amount,sourceCurrency:'USD',destinationCurrency:dest,
    quotes:methods.filter(([c])=>c===dest).map(([,deliveryMethod])=>({deliveryMethod,exchangeRate:110,destinationAmount:amount*110}))}});
};
const provider=live?configuredReads(process.env,pool,transport):new FinxplorReads('offline-fixture',transport);
try{
  assert.deepEqual(await accountMigrationPlan(db),[]);
  await db.query('BEGIN');
  await db.query("SET LOCAL lock_timeout='3s'");
  for(const name of ['finxplor_jobs','finxplor_observations','finxplor_rate_observations'])
    await db.query('CREATE TABLE '+fixtureSql('npay_app.'+name)+' (LIKE npay_app.'+name+' INCLUDING ALL)');
  for(const file of ['001_accounts.sql','005_finxplor_transfer_drafts.sql','010_finxplor_operator_scope.sql','016_agent_exchange_rates.sql']){
    const sql=await readFile(new URL('../../database/accounts/'+file,import.meta.url),'utf8');
    await db.query(fixtureSql(sql));
  }
  await db.query(fixtureSql('ALTER TABLE npay_app.finxplor_sandbox_drafts ADD COLUMN quote_observation_id uuid'));
  const session=async(role,channel)=>{
    const token=randomBytes(32).toString('base64url');
    const {rows:[actor]}=await fixturePool.query("INSERT INTO npay_app.accounts(role,name,email,password_hash) VALUES($1,'Test operator',$2,'unusable-fixture') RETURNING id",
      [role,role+'@example.invalid']);
    await fixturePool.query("INSERT INTO npay_app.sessions VALUES($1,$2,$3,now()+interval '5 minutes')",[digest(token),actor.id,channel]);
    return channel==='mobile'?{Authorization:'Bearer '+token}:{Cookie:'npay_admin_session='+token};
  };
  const agent=await session('agent','mobile'),admin=await session('admin','admin');
  class FeatureTest {}
  Module({controllers:[AgentFinxplorController,AdminFinxplorController,AdminRateController],providers:[FinxplorService,
    {provide:'NPAY_ACCOUNT_POOL',useValue:fixturePool},{provide:'FINXPLOR_SANDBOX_READS',useValue:provider}]})(FeatureTest);
  app=await NestFactory.create(FeatureTest,{logger:false,abortOnError:false});
  await app.listen(0,'127.0.0.1');
  const base=(await app.getUrl())+'/v1/';
  async function call(path,status,headers={},body){
    const r=await fetch(base+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...headers},
      body:body?JSON.stringify(body):undefined});
    assert.equal(r.status,status,path);checks++;return r.json();
  }
  const mobile='mobile/finxplor/',review='admin/finxplor/drafts';
  await call(mobile+'routes',401);await call(mobile+'routes',401,admin);await call(review,401,agent);
  await call(review+'/monitoring',401,agent);await call(review+'/monitoring',401);
  assert.equal((await call(review+'/monitoring',200,admin)).executionEnabled,false);
  await call(mobile+'estimates',401,{},{});await call(mobile+'estimates',401,admin,{});
  await call(mobile+'estimates',400,agent,{amountMinor:'1',fee:'0'});
  const {options,estimateOptions}=await call(mobile+'routes',200,agent);
  assert.ok(options.every(o=>['INR','BDT','PKR'].includes(o.currency)));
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
    assert.equal((await call(pricing,200,admin)).pairs.length,3);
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
    const [first,second]=await Promise.all([call(mobile+'drafts',200,headers,request),call(mobile+'drafts',200,headers,request)]);
    assert.equal(first.id,second.id);
    assert.equal(first.agentPrice.receive.amountMinor,'22625');
    const withdraw={source:'WITHDRAWN',currency:'PKR',expectedRevision:1,requestId:randomUUID()};
    await call(pricing,200,writer,withdraw);
    assert.ok(!(await call(mobile+'pricing',200,agent)).rates.some(p=>p.currency==='PKR'));
    assert.equal((await call(mobile+'drafts/'+first.id,200,agent)).agentPrice.rate,'113.125');
    await call(mobile+'estimates',409,agent,{...request,agentRateId:published.id});
    console.log('PASS admin publication, agent pricing, immutable draft price, replay, stale revision and withdrawal');
    assert.equal((await call(mobile+'drafts?currency=PKR',200,agent)).drafts.length,2);
    permittedCountries=['India'];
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
  }
  console.log(checks,'HTTP checks passed;',providerCalls,live?'authenticated sandbox reads':'fixture reads');
}finally{
  try{await app?.close();}finally{
    try{await db.query('ROLLBACK');assert.equal((await db.query('SELECT to_regclass($1) AS t',[fixtureSql('npay_app.finxplor_sandbox_drafts')])).rows[0].t,null);}
    finally{db.release();await pool.end();}
  }
}
