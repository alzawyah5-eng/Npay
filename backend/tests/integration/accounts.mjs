import 'reflect-metadata';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createDecipheriv} from 'node:crypto';
import {Module} from '@nestjs/common';
import {NestFactory} from '@nestjs/core';
import {accountPool,bootstrapAccounts,matchesPassword} from '../../database/accounts.mjs';
import {onboardingKey} from '../../database/onboarding.mjs';
import {AccountsController,PayoutVerificationController} from '../../dist/api/src/modules/accounts.controller.js';
import {registerNotificationHandler} from '../../packages/provider-photonpay/notification-handler.mjs';

const pool=accountPool(process.env);
let app,client;
const unique=randomUUID(),email=unique+'@example.invalid';
try {
  const repeat=await bootstrapAccounts(pool,process.env);
  assert.equal(repeat.applied,0);assert.equal(repeat.adminSeeded,false);
  client=await pool.connect();
  await client.query('BEGIN');
  class Verification {}
  Module({controllers:[AccountsController,PayoutVerificationController],providers:[{provide:'NPAY_ACCOUNT_POOL',useValue:client}]})(Verification);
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
  const current=(await call('admin','agent',200,undefined,cookie)).data.agent;
  if(current)console.log('Existing agent preserved. New-agent and top-up scenarios skipped.');
  else {
    const password=randomBytes(20).toString('hex'),fake=Buffer.from('%PDF-1.4\nSynthetic attachment for local verification\n%%EOF');
    const documents=Object.fromEntries(['idFront','idBack','tradeLicense','agreement'].map(k=>[k,fake.toString('base64')]));
    const fields={name:'Verification agent',email,password,mobile:'+971500000001',nationality:'Synthetic',
      emiratesId:'784200000000001',idExpiry:'2030-12-01',address:'Test address',company:'Test shop',
      licenseNumber:'TEST-ONLY',licenseExpiry:'2030-01-01',businessAddress:'Test business address',documents};
    await call('admin','agent',400,{...fields,documents:{...documents,idBack:''}},cookie);
    await call('mobile','agent',400,{...fields,idExpiry:'2030-02-31'},adminBearer);
    const {data:{agent}}=await call('admin','agent',201,fields,cookie);
    await call('mobile','agent',409,fields,adminBearer);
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
    await call('mobile','agent',403,undefined,header);
    const first=await call('mobile','top-ups',200,{amountMinor:'1250'},header),retry=await call('mobile','top-ups',200,{amountMinor:'1250'},header);
    assert.equal(first.data.status,'pending');assert.equal(retry.data.id,first.data.id);
    await call('mobile','top-ups',409,{amountMinor:'1500'},header);
    await call('mobile','logout',200,{},header);await call('mobile','me',401,undefined,header);
    console.log('PASS complete onboarding, encrypted profile and four documents, password hash, mobile-only agent, pending top-up and exact retry');
  }
  await call('admin','logout',200,{},cookie);await call('admin','me',401,undefined,cookie);
  await client.query('ROLLBACK');
  assert.equal((await client.query('SELECT count(*)::integer AS total FROM npay_app.accounts WHERE email=$1',[email])).rows[0].total,0);
  console.log('PASS rollback on npay_local confirmed');
}finally{
  if(app)await app.close();
  if(client){await client.query('ROLLBACK');client.release();}
  await pool.end();
}
