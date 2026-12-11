import 'reflect-metadata';
import assert from 'node:assert/strict';
import {rollbackPool} from './rollback-pool.mjs';
import {randomBytes,randomUUID,createDecipheriv} from 'node:crypto';
import {Module} from '@nestjs/common';
import {NestFactory} from '@nestjs/core';
import {accountPool,bootstrapAccounts,matchesPassword} from '../../database/accounts.mjs';
import {onboardingKey} from '../../database/onboarding.mjs';
import {AccountsController,PayoutVerificationController} from '../../dist/api/src/modules/accounts.controller.js';
import {registerNotificationHandler} from '../../packages/provider-photonpay/notification-handler.mjs';

const pool=accountPool(process.env);
let app,client;
const unique=randomUUID(),email=unique+'@example.invalid',otherEmail=unique+'-two@example.invalid';
try {
  const repeat=await bootstrapAccounts(pool,process.env);
  assert.equal(repeat.applied,0);assert.equal(repeat.adminSeeded,false);
  client=await pool.connect();
  await client.query('BEGIN');
  class Verification {}
  Module({controllers:[AccountsController,PayoutVerificationController],providers:[{provide:'NPAY_ACCOUNT_POOL',useValue:rollbackPool(client)}]})(Verification);
  app=await NestFactory.create(Verification,{logger:false,abortOnError:false});
  registerNotificationHandler(app.getHttpAdapter().getInstance(),client,{...process.env,PHOTONPAY_PRODUCTION_WEBHOOK_HINTS_ENABLED:'false'});
  await app.listen(0,'127.0.0.1');
  const base=await app.getUrl()+'/v1/';
  async function call(channel,path,status,body,headers={}){
    const response=await fetch(base+channel+'/'+path,{method:body?'POST':'GET',
      headers:{'Content-Type':'application/json',...headers},body:body?JSON.stringify(body):undefined});
    assert.equal(response.status,status,channel+'/'+path+' returned '+response.status);
    return {data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
  }
  const seed={email:process.env.NPAY_ADMIN_EMAIL,password:process.env.NPAY_ADMIN_PASSWORD};
  const web=await call('admin','login',200,seed),cookie={Cookie:web.cookie};
  await call('admin','payout-verification/alerts',401);
  await call('admin','payout-verification/alerts',200,undefined,cookie);
  await call('mobile','payout-verification/alerts',403);
  for(let i=0;i<2;i++)await call('webhooks','photonpay',404,{type:'duplicate-synthetic-observation'});
  const mobile=await call('mobile','login',200,seed),adminBearer={Authorization:'Bearer '+mobile.data.token};
  assert.equal(web.data.principal.role,'admin');assert.ok(!('token' in web.data));
  assert.equal((await call('mobile','me',200,undefined,adminBearer)).data.role,'admin');
  await call('admin','me',401,undefined,adminBearer);await call('mobile','me',401,undefined,cookie);
  await call('admin','agent',401,{});await call('admin','agent',400,{},cookie);
  console.log('PASS repeat startup, seeded admin, web and mobile access, channel isolation and required fields');
  await call('admin','agents',401);
  const original=(await call('admin','agents',200,undefined,cookie)).data.agents;
  const current=(await call('admin','agent',200,undefined,cookie)).data.agent;
  {
    const password=randomBytes(20).toString('hex'),fake=Buffer.from('%PDF-1.4\nSynthetic attachment for local verification\n%%EOF');
    const documents=Object.fromEntries(['idFront','idBack','tradeLicense','agreement'].map(k=>[k,fake.toString('base64')]));
    const fields={name:'Verification agent',email,password,mobile:'+971500000001',nationality:'Synthetic',
      emiratesId:'784200000000001',idExpiry:'2030-12-01',address:'Test address',company:'Test shop',
      licenseNumber:'TEST-ONLY',licenseExpiry:'2030-01-01',businessAddress:'Test business address',documents};
    await call('admin','agent',400,{...fields,documents:{...documents,idBack:''}},cookie);
    await call('mobile','agent',400,{...fields,idExpiry:'2030-02-31'},adminBearer);
    const {data:{agent}}=await call('admin','agent',201,fields,cookie);
    const {data:{agent:second}}=await call('admin','agent',201,{...fields,name:'Second verification agent',email:otherEmail,emiratesId:'784200000000002',licenseNumber:'TEST-TWO'},cookie);
    await call('mobile','agent',409,{...fields,email:email.toUpperCase()},adminBearer);
    const all=(await call('admin','agents',200,undefined,cookie)).data.agents;
    assert.equal(all.length,original.length+2);
    assert.ok([agent,second,...original].every(a=>all.some(row=>row.id===a.id)));
    if(current)assert.ok((await call('admin','agent',200,undefined,cookie)).data.agent.id===current.id);
    const {rowCount:extraAdmin}=await client.query("INSERT INTO npay_app.accounts(role,name,email,password_hash) VALUES('admin','Synthetic',$1,'unused') ON CONFLICT DO NOTHING",[unique+'-admin@example.invalid']);
    assert.equal(extraAdmin,0);
    assert.deepEqual(Object.keys(agent).sort(),['email','id','name','role']);
    const {rows:[record]}=await client.query('SELECT password_hash,profile_ciphertext FROM npay_app.accounts a JOIN npay_app.agent_onboarding p ON p.account_id=a.id WHERE a.id=$1',[agent.id]);
    assert.ok(await matchesPassword(password,record.password_hash));assert.ok(!record.profile_ciphertext.includes(Buffer.from(fields.emiratesId)));
    const key=await onboardingKey(client);
    function open(bytes,kind){const d=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));d.setAuthTag(bytes.subarray(12,28));d.setAAD(Buffer.from(agent.id+'/'+kind));return Buffer.concat([d.update(bytes.subarray(28)),d.final()]);}
    assert.ok(JSON.parse(open(record.profile_ciphertext,'profile')).emiratesId===fields.emiratesId);
    const {rows:files}=await client.query('SELECT kind,ciphertext FROM npay_app.agent_documents WHERE account_id=$1',[agent.id]);
    assert.equal(files.length,4);for(const file of files)assert.ok(open(file.ciphertext,file.kind).equals(fake));
    await call('admin','login',401,{email,password});
    const agentLogin=await call('mobile','login',200,{email,password}),header={Authorization:'Bearer '+agentLogin.data.token,'Idempotency-Key':randomUUID()};
    const otherLogin=await call('mobile','login',200,{email:otherEmail,password});
    assert.equal(agentLogin.data.principal.id,agent.id);
    assert.equal(otherLogin.data.principal.id,second.id);
    await call('mobile','agent',403,undefined,header);
    await call('mobile','agents',403,undefined,header);
    await call('mobile','agent',403,fields,header);
    const evidence={amountMinor:'1250',document:fake.toString('base64')};
    await call('mobile','top-ups',400,{amountMinor:'1250'},header);
    await call('mobile','top-ups',400,{...evidence,document:Buffer.from('invalid file').toString('base64')},header);
    await call('mobile','top-ups',400,{...evidence,document:Buffer.from('%PDF-1.4 incomplete').toString('base64')},header);
    for (const [mime,hex] of [
      ['image/png','89504e470d0a1a0a0000000d4948445200000001000000010804000000b51c0c020000000b4944415478da6364f80f00010501012718e3660000000049454e44ae426082'],
      ['image/jpeg','ffd8ffe000104a46494600010100000100010000ffd9'],
    ]) {
      const item=await call('mobile','top-ups',200,{...evidence,document:Buffer.from(hex,'hex').toString('base64')},{...header,'Idempotency-Key':randomUUID()});
      assert.equal((await client.query('SELECT mime_type FROM npay_app.top_up_receipts WHERE request_id=$1',[item.data.id])).rows[0].mime_type,mime);
    }
    const first=await call('mobile','top-ups',200,evidence,header),retry=await call('mobile','top-ups',200,evidence,header);
    assert.equal(first.data.status,'pending');assert.equal(retry.data.id,first.data.id);
    await call('mobile','top-ups',409,{...evidence,amountMinor:'1500'},header);
    const different=Buffer.from('%PDF-1.4\nDifferent fixture\n%%EOF').toString('base64');
    await call('mobile','top-ups',409,{...evidence,document:different},header);
    const readPath='workspace/topups/'+first.data.id+'/receipt';
    await call('admin',readPath,401);
    await call('mobile',readPath,403,undefined,header);
    const response=await fetch(base+'admin/'+readPath,{headers:cookie});
    assert.equal(response.status,200);
    assert.equal(response.headers.get('content-type'),'application/pdf');
    assert.match(response.headers.get('content-disposition'),/^attachment;/);
    assert.ok(fake.equals(Buffer.from(await response.arrayBuffer())));
    const {rows:[stored]}=await client.query('SELECT sha256,ciphertext FROM npay_app.top_up_receipts WHERE request_id=$1',[first.data.id]);
    assert.equal(response.headers.get('x-receipt-sha256'),stored.sha256);
    assert.ok(!stored.ciphertext.includes(fake));
    const other={Authorization:'Bearer '+otherLogin.data.token};
    const {rows:[old]}=await client.query(`INSERT INTO npay_app.top_up_requests(account_id,request_key,amount_minor,status)
      VALUES($1,$2,100,'approved') RETURNING id`,[agent.id,randomUUID()]);
    const oldPath='top-ups/'+old.id+'/receipt';
    assert.ok((await call('mobile','top-ups/missing-receipts',200,undefined,header)).data.items.some(r=>r.id===old.id));
    assert.ok(!(await call('mobile','top-ups/missing-receipts',200,undefined,other)).data.items.some(r=>r.id===old.id));
    await call('mobile',oldPath,404,{document:evidence.document},other);
    await call('mobile',oldPath,200,{document:evidence.document},header);
    await call('mobile',oldPath,200,{document:evidence.document},header);
    await call('mobile',oldPath,409,{document:different},header);
    assert.ok(!(await call('mobile','top-ups/missing-receipts',200,undefined,header)).data.items.some(r=>r.id===old.id));
    assert.equal((await client.query('SELECT status FROM npay_app.top_up_requests WHERE id=$1',[old.id])).rows[0].status,'approved');
    await client.query('SET CONSTRAINTS ALL IMMEDIATE');
    await client.query('SAVEPOINT no_file');
    await assert.rejects(client.query('INSERT INTO npay_app.top_up_requests(account_id,request_key,amount_minor) VALUES($1,$2,100)',[agent.id,randomUUID()]),{code:'23514'});
    await client.query('ROLLBACK TO SAVEPOINT no_file');
    assert.equal((await client.query('SELECT count(*)::int AS n FROM npay_app.top_up_receipt_access WHERE request_id=$1',[first.data.id])).rows[0].n,1);
    console.log('PASS required file, encrypted storage, authenticated download, audit, immutable retries and owner-only legacy attachment');
    await call('mobile','logout',200,{},header);await call('mobile','me',401,undefined,header);
    console.log('PASS two new agents alongside existing accounts, directory, unique admin and email, encrypted profile and four documents, mobile login, agent access restrictions and top-up retry');
  }
  await call('admin','logout',200,{},cookie);await call('admin','me',401,undefined,cookie);
  await client.query('ROLLBACK');
  assert.equal((await client.query('SELECT count(*)::integer AS total FROM npay_app.accounts WHERE email=ANY($1::text[])',[[email,otherEmail]])).rows[0].total,0);
  console.log('PASS rollback on npay_local confirmed');
}finally{
  if(app)await app.close();
  if(client){await client.query('ROLLBACK');client.release();}
  await pool.end();
}
