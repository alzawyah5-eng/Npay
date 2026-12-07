// Retains synthetic records only under the dedicated mock account in npay_local.
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {accountPool,accountMigrationPlan} from '../../database/accounts.mjs';
import {mockAccount,sandboxAccount,scoped,pollJob,claimReadSlot,saveQuote} from '../../integrations/finxplorconnect/monitor.mjs';
import {rehearseCreate,mockResult} from '../../integrations/finxplorconnect/mock-execution.mjs';
import {FinxplorError} from '../../integrations/finxplorconnect/client.mts';
import {waitForRestart} from './finxplor-restart.mjs';

const pool=accountPool(process.env);
after(()=>pool.end());
test('restart readiness requires a changed database boot timestamp after a transient disconnect',async()=>{
  const boot=new Date('2026-01-01T00:00:00Z');
  let calls=0;
  const slow={async query(){calls++;if(calls===1)throw Error('connection closed');
    return {rows:[{started:calls===2?boot:new Date(boot.valueOf()+1000)}]};}};
  await waitForRestart(slow,boot.toISOString(),5000,1);
  assert.equal(calls,3);
  await assert.rejects(waitForRestart({query:async()=>({rows:[{started:boot}]})},boot.toISOString(),10,1),/new start time/);
});
const sender={firstName:'Test',lastName:'Sender',email:'sender@example.invalid',phone:'0000001',phoneCode:'+999',
  dateOfBirth:'2000-01-01',address:'Fixture address',city:'Fixture city',state:'Fixture state',postcode:'00000',
  country:'United Arab Emirates',countryCodeIso2:'AE',countryCodeIso3:'ARE',idType:'fixture',idNumber:'TEST-ID',
  idIssueDate:'2025-01-01',idExpiryDate:'2030-01-01'};
const beneficiary={firstName:'Test',lastName:'Recipient',phone:'0000002',phoneCode:'+999',accountNumber:'TEST-ACCOUNT',
  bankName:'Fixture bank',address:'Fixture street',city:'Fixture city',country:'India',countryCodeIso2:'IN',countryCodeIso3:'IND'};
async function terms(available='50500',provider=available){
  const {rows:[row]}=await scoped(pool,mockAccount,db=>db.query(`INSERT INTO npay_app.finxplor_mock_capacity
    (account_id,currency,available_minor,provider_minor) VALUES($1,'USD',$2,$3) RETURNING id`,[mockAccount,available,provider]));
  return {account:mockAccount,intent:randomUUID(),capacity:row.id,environment:'mock',
    input:{source:{currency:'USD',amountMinor:'50000'},destination:'INR',deliveryMethod:'BankAccount',
      remittancePurpose:'Education',sender,beneficiary,idempotencyKey:randomUUID()},
    approval:{maker:randomUUID(),checker:randomUUID(),merchant:true,route:true,kyc:true,beneficiary:true,consent:true,
      payment:true,compliance:true,operatorMfa:true,funding:true,feeMinor:'500',totalMinor:'50500',maxTotalMinor:'50500',
      rate:'83.25',receiveMinor:'4162500',expiresAt:new Date(Date.now()+60000).toISOString()}};
}
function response(){
  const id='TEST-'+randomUUID();
  return {success:true,resourceId:id,data:{transactionId:id,status:'Processing',
    quote:{currencyPair:'USD/INR',sourceAmount:500,transactionFee:5,totalClientPays:505,destinationAmount:41625,exchangeRate:83.25},
    wallet:{previousBalance:1000,currentBalance:495}}};
}
test('applied checksums, restricted runtime role and forced mock account scope',async()=>{
  assert.deepEqual(await accountMigrationPlan(pool),[]);
  const {rows:[role]}=await pool.query('SELECT current_database() AS db,rolname,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user');
  assert.deepEqual(role,{db:'npay_local',rolname:'npay_accounts',rolsuper:false,rolbypassrls:false});
  const t=await terms();
  const sql='SELECT id FROM npay_app.finxplor_mock_capacity WHERE id=$1';
  assert.equal((await pool.query(sql,[t.capacity])).rowCount,0);
  assert.equal((await scoped(pool,sandboxAccount,db=>db.query(sql,[t.capacity]))).rowCount,0);
  assert.equal((await scoped(pool,mockAccount,db=>db.query(sql,[t.capacity]))).rowCount,1);
  assert.equal((await pool.query(sql,[t.capacity])).rowCount,0);
});
test('concurrent identical submissions reserve once, with immutable results and recoverable identity',async()=>{
  const t=await terms(),raw=JSON.stringify(response());
  const [a,b]=await Promise.all([rehearseCreate(pool,t,raw),rehearseCreate(pool,t,raw)]);
  assert.equal(a.id,b.id);
  const reopened=accountPool(process.env);
  try{assert.equal((await mockResult(reopened,a.id)).state,'PROCESSING');}finally{await reopened.end();}
  assert.equal((await rehearseCreate(pool,t,raw)).id,a.id);
  await assert.rejects(rehearseCreate(pool,{...t,input:{...t.input,remittancePurpose:'Medical'}},raw),/IDEMPOTENCY_CONFLICT/);
  const {rows:[line]}=await scoped(pool,mockAccount,db=>db.query(`SELECT c.available_minor,c.provider_minor,t.debit_minor,
    r.total_minor,r.previous_minor-r.current_minor AS deduction FROM npay_app.finxplor_mock_capacity c
    JOIN npay_app.finxplor_mock_attempts a ON a.capacity_id=c.id JOIN npay_app.finxplor_mock_terms t ON t.attempt_id=a.id
    JOIN npay_app.finxplor_mock_results r ON r.attempt_id=a.id WHERE c.id=$1`,[t.capacity]));
  assert.deepEqual(line,{available_minor:'0',provider_minor:'0',debit_minor:'50500',total_minor:'50500',deduction:'50500'});
  await assert.rejects(scoped(pool,mockAccount,db=>db.query('UPDATE npay_app.finxplor_mock_results SET fee_minor=0 WHERE attempt_id=$1',[a.id])));
});
test('quote observation and all method prices are recorded atomically; duplicate methods roll back',async()=>{
  const quote={source:{currency:'USD',amountMinor:'50000'},destination:'INR',methods:[{
    deliveryMethod:'UPI',exchangeRate:'83.7942',receive:{currency:'INR',amountMinor:'4189710'}
  }]};
  const {npayQuoteId}=await saveQuote(pool,mockAccount,quote);
  const read=account=>scoped(pool,account,db=>db.query(`SELECT trim_scale(rate)::text AS rate,receive_minor
    FROM npay_app.finxplor_quote_methods WHERE account_id=$1 AND quote_id=$2`,[account,npayQuoteId]));
  assert.deepEqual((await read(mockAccount)).rows,[{rate:'83.7942',receive_minor:'4189710'}]);assert.equal((await read(sandboxAccount)).rowCount,0);
  await assert.rejects(saveQuote(pool,mockAccount,{...quote,methods:[...quote.methods,...quote.methods]}),e=>e.code==='23505');
});
test('independent workers share ten rolling read slots in the mock account',async()=>{
  const other=accountPool(process.env);
  try{
    const attempts=await Promise.allSettled(Array.from({length:16},(_,i)=>claimReadSlot(i%2?pool:other,mockAccount)));
    const denied=attempts.filter(r=>r.status==='rejected');
    assert.ok(denied.length>=6);assert.ok(denied.every(r=>r.reason.code==='LOCAL_RATE_LIMIT'));
    const active=await scoped(pool,mockAccount,db=>db.query("SELECT slot FROM npay_app.finxplor_read_slots WHERE account_id=$1 AND used_at>clock_timestamp()-interval '1 minute'",[mockAccount]));
    assert.equal(active.rowCount,10);
  }finally{await other.end();}
});
test('two different intents cannot jointly overspend agent capacity or provider funds',async()=>{
  for(const [agent,provider] of [['50500','101000'],['101000','50500']]){
    const a=await terms(agent,provider),b={...a,intent:randomUUID(),input:{...a.input,idempotencyKey:randomUUID()}};
    const calls=await Promise.allSettled([a,b].map(t=>rehearseCreate(pool,t,JSON.stringify(response()))));
    assert.equal(calls.filter(r=>r.status==='fulfilled').length,1);
    assert.match(calls.find(r=>r.status==='rejected').reason.message,/MOCK_RESERVATION_DENIED/);
  }
});
test('missing authority, expired terms, route changes and exceeding the cap fail before reservation',async()=>{
  const t=await terms();
  for(const field of ['merchant','route','kyc','beneficiary','consent','payment','compliance','operatorMfa','funding']){
    await assert.rejects(rehearseCreate(pool,{...t,approval:{...t.approval,[field]:false}},null),/AUTHORIZATION_REQUIRED/);
  }
  for(const approval of [{checker:t.approval.maker},{maxTotalMinor:'50499'},{expiresAt:'2000-01-01T00:00:00Z'}]){
    await assert.rejects(rehearseCreate(pool,{...t,approval:{...t.approval,...approval}},null));
  }
  await assert.rejects(rehearseCreate(pool,{...t,input:{...t.input,destination:'PHP'}},null));
  assert.equal((await scoped(pool,mockAccount,db=>db.query('SELECT id FROM npay_app.finxplor_mock_attempts WHERE intent=$1',[t.intent]))).rowCount,0);
});
test('timeout, invalid acknowledgement and conflicting provider references retain original attempt',async()=>{
  for(const [raw,state] of [[null,'OUTCOME_UNKNOWN'],['not-json','MANUAL_REVIEW']]){
    const t=await terms(),row=await rehearseCreate(pool,t,raw);
    assert.equal(row.state,state);assert.deepEqual(await rehearseCreate(pool,t,JSON.stringify(response())),row);
  }
  const raw=JSON.stringify(response());
  await rehearseCreate(pool,await terms(),raw);
  const conflict=await rehearseCreate(pool,await terms(),raw);
  assert.deepEqual(conflict.exceptions,['REFERENCE_CONFLICT']);
});
test('process exit immediately after a committed claim recovers as unknown without resubmission',async()=>{
  const t=await terms();
  const worker=`
    import {accountPool} from './backend/database/accounts.mjs';
    import {rehearseCreate} from './backend/integrations/finxplorconnect/mock-execution.mjs';
    const pool=accountPool(process.env);
    let input='';for await(const chunk of process.stdin)input+=chunk;
    const crashPool={connect:async()=>{
      const db=await pool.connect();return {release:()=>db.release(),query:async(sql,args)=>{
        const result=await db.query(sql,args);if(sql==='COMMIT')process.exit(71);return result;
      }};
    }};
    await rehearseCreate(crashPool,JSON.parse(input),null);
  `;
  const child=spawn(process.execPath,['--input-type=module','-e',worker],{
    cwd:new URL('../../../',import.meta.url),stdio:['pipe','ignore','ignore'],windowsHide:true,
    env:{NPAY_ENV:process.env.NPAY_ENV,N_PAY_DB_URL:process.env.N_PAY_DB_URL,SystemRoot:process.env.SystemRoot}
  });
  const exit=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
  child.stdin.end(JSON.stringify(t));
  assert.equal(await exit,71);
  const resumed=await rehearseCreate(pool,t,JSON.stringify(response()));
  assert.equal(resumed.state,'OUTCOME_UNKNOWN');
  const persisted=await scoped(pool,mockAccount,db=>db.query(`SELECT a.reserved_minor,r.transaction_id
    FROM npay_app.finxplor_mock_attempts a LEFT JOIN npay_app.finxplor_mock_results r ON a.id=r.attempt_id
    WHERE a.intent=$1`,[t.intent]));
  assert.deepEqual(persisted.rows,[{reserved_minor:'50500',transaction_id:null}]);
});
test('changed fees, rate, receiving amount and wallet movement are retained for manual review',async()=>{
  const r=response();Object.assign(r.data.quote,{transactionFee:6,totalClientPays:506,exchangeRate:84,destinationAmount:41999});
  const result=await rehearseCreate(pool,await terms(),JSON.stringify(r));
  assert.equal(result.state,'MANUAL_REVIEW');
  for(const c of ['RATE_AMOUNT','WALLET_MOVEMENT','FEE','EXCHANGE_RATE','RECEIVING_AMOUNT','TOTAL_DEBIT'])assert.ok(result.exceptions.includes(c));
});
test('a reclaimed worker lease fences late results on separate connections', {timeout:20000},async()=>{
  const id='TEST-'+randomUUID();
  const {rows:[job]}=await scoped(pool,mockAccount,db=>db.query("INSERT INTO npay_app.finxplor_jobs(account_id,kind,subject) VALUES($1,'status',$2) RETURNING id",[mockAccount,id]));
  const options={account:mockAccount,kind:'status',subject:id};
  const started=Promise.withResolvers(),release=Promise.withResolvers();
  const slow=pollJob(pool,{status:async()=>{started.resolve();await release.promise;return {transactionId:id,providerStatus:'Processing'};}},options);
  try{
    await Promise.race([started.promise,slow.then(()=>{throw Error('Lease was not claimed');})]);
    const client={status:async()=>({transactionId:id,providerStatus:'Completed'})};
    assert.equal(await pollJob(pool,client,options),null);
    await scoped(pool,mockAccount,db=>db.query("UPDATE npay_app.finxplor_jobs SET due_at=now()-interval '1 second' WHERE id=$1",[job.id]));
    assert.equal((await pollJob(pool,client,options)).code,'COMPLETION_REQUIRES_EVIDENCE');
  }finally{release.resolve();}
  assert.equal(await slow,null);
  const events=await scoped(pool,mockAccount,db=>db.query('SELECT code FROM npay_app.finxplor_observations WHERE job_id=$1',[job.id]));
  assert.deepEqual(events.rows,[{code:'COMPLETION_REQUIRES_EVIDENCE'}]);
});

test('history pages retain distinct references and contradictory statuses, without new financial effects',async()=>{
  const subject='TEST-'+randomUUID(),ref='TEST-'+randomUUID(),other='TEST-'+randomUUID();
  const options={account:mockAccount,kind:'history',subject};
  const {rows:[job]}=await scoped(pool,mockAccount,db=>db.query(
    "INSERT INTO npay_app.finxplor_jobs(account_id,kind,subject) VALUES($1,'history',$2) RETURNING id",[mockAccount,subject]));
  async function observe(rows){
    await scoped(pool,mockAccount,db=>db.query('UPDATE npay_app.finxplor_jobs SET due_at=now() WHERE id=$1',[job.id]));
    return pollJob(pool,{list:async()=>({pagination:{total:rows.length,hasNextPage:false},rows})},options);
  }
  await observe([{transactionId:ref,providerStatus:'Processing'}]);
  await observe([{transactionId:other,providerStatus:'Completed'}]);
  await observe([{transactionId:ref,providerStatus:'Completed'}]);
  await observe([{transactionId:ref,providerStatus:'Processing'}]);
  const query=db=>db.query('SELECT reference,last_reported_status,contradictory FROM npay_app.finxplor_transfer_history WHERE reference=ANY($1::text[])',[[ref,other]]);
  const {rows}=await scoped(pool,mockAccount,query);
  assert.equal(rows.length,2);
  assert.deepEqual(rows.find(r=>r.reference===ref),{reference:ref,last_reported_status:'Processing',contradictory:true});
  assert.equal((await scoped(pool,sandboxAccount,query)).rowCount,0);
  assert.equal((await query(pool)).rowCount,0);
  const pending=await scoped(pool,mockAccount,db=>db.query("SELECT id FROM npay_app.finxplor_jobs WHERE kind='status' AND subject=$1",[ref]));
  assert.equal(pending.rowCount,1);
});

test('shared local read budget defers a job without spending a provider retry',async()=>{
  const id='TEST-'+randomUUID();
  await scoped(pool,mockAccount,db=>db.query("INSERT INTO npay_app.finxplor_jobs(account_id,kind,subject,failures) VALUES($1,'status',$2,2)",[mockAccount,id]));
  const client={status:async()=>{throw new FinxplorError(429,'LOCAL_RATE_LIMIT');}};
  const result=await pollJob(pool,client,{account:mockAccount,kind:'status',subject:id});
  assert.equal(result.outcome,'DEFERRED');
  const {rows:[state]}=await scoped(pool,mockAccount,db=>db.query(
    "SELECT failures,polls,paused,lease IS NULL AS released,due_at>now() AS deferred FROM npay_app.finxplor_jobs WHERE kind='status' AND subject=$1",[id]));
  assert.deepEqual(state,{failures:2,polls:0,paused:false,released:true,deferred:true});
});
