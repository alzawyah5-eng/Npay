import assert from 'node:assert/strict';
import {Module} from '@nestjs/common';
import {NestFactory} from '@nestjs/core';
import {AdminWorkspaceController} from '../../dist/api/src/modules/admin-workspace.controller.js';
import {rollbackPool} from './rollback-pool.mjs';
import {randomUUID,createHash,randomBytes} from 'node:crypto';
import {AgentWorkspaceController} from '../../dist/api/src/modules/agent-workspace.controller.js';
import {AgentRequestsController,AdminAgentSupportController} from '../../dist/api/src/modules/agent-requests.controller.js';
import {AgentAccessController,AdminAgentAccessController} from '../../dist/api/src/modules/agent-access.controller.js';
import {AccountsController} from '../../dist/api/src/modules/accounts.controller.js';
import {totp} from '../../packages/security/index.mjs';
import {accountPool} from '../../database/accounts.mjs';
import {id as seedId} from '../../database/seeds/dedicated.mjs';
import {verifyContainer} from '../../scripts/local/dedicated-container.mjs';

// One transaction, two unrelated synthetic agent identities, rollback even on failure.
verifyContainer();
const pool=accountPool(process.env),db=await pool.connect();
const account=randomUUID(),other=randomUUID(),key=randomUUID(),bytes=()=>randomBytes(32);
try {
  await db.query('BEGIN');
  await db.query("SET LOCAL jit=off");
  await db.query("SET LOCAL statement_timeout='90s'");
  const identity=(await db.query('SELECT current_database() AS db, session_user AS role')).rows[0];
  assert.deepEqual(identity,{db:'npay_local',role:'npay_accounts'});
  const summary=async id=>(await db.query("SELECT npay_private.mobile_workspace($1,'home',NULL,NULL) AS r",[id])).rows[0].r;
  assert.equal((await summary(account)).wallet,null);
  const {rows:[admin]}=await db.query("SELECT id FROM npay_app.accounts WHERE role='admin'");
  const seedCustomers=[seedId('customer'),seedId('unverified')];
  assert.equal((await db.query("SELECT * FROM npay_private.directory_codes($1,'customers',$2::uuid[])",[admin.id,seedCustomers])).rowCount,0);
  assert.equal((await db.query("SELECT * FROM npay_private.directory_codes($1,'kyc',$2::uuid[])",[admin.id,[seedId('kyc')]])).rowCount,0);
  const {rows:[{data}]}=await db.query("SELECT npay_private.dashboard_read($1,'wallets',NULL,NULL) AS data",[admin.id]);
  assert.ok(data.branches.length);
  for(const id of [account,other])await db.query('SELECT npay_private.dashboard_open_wallet($1,$2,$3,100000)',[admin.id,id,data.branches[0].id]);
  const token=randomBytes(32).toString('base64url');
  const insertAgent=async()=> (await db.query("INSERT INTO npay_app.accounts(id,role,name,email,password_hash) VALUES($1,'agent','Synthetic workspace test',$2,'NO_PASSWORD_LOGIN') RETURNING agent_code",[account,account+'@example.invalid'])).rows[0].agent_code;
  await db.query('SAVEPOINT agent_onboarding');
  const trialAgentCode=await insertAgent();
  await db.query('ROLLBACK TO SAVEPOINT agent_onboarding');
  assert.equal(await insertAgent(),trialAgentCode);
  await db.query("INSERT INTO npay_app.sessions(token_digest,account_id,channel,expires_at) VALUES($1,$2,'mobile',now()+interval '5 minutes')",[createHash('sha256').update(token).digest(),account]);
  const scope=rollbackPool(db);
  const api=new AgentWorkspaceController(scope);
  const mkReq=(body,requestKey,origin)=>({body,path:'/v1/mobile/workspace',get:name=>({Authorization:'Bearer '+token,'Idempotency-Key':requestKey,Origin:origin})[name]});
  for (const origin of ['http://localhost:4300','http://127.0.0.1:4300']) await api.read(mkReq({},undefined,origin),'home');
  for (const origin of ['http://localhost:3000','https://untrusted.invalid']) await assert.rejects(api.read(mkReq({},undefined,origin),'home'), e=>e.getStatus()===403);
  const active=(await summary(account)).wallet;
  assert.equal(active.availableMinor,'0');assert.equal(active.reservedMinor,'0');assert.equal(active.status,'ACTIVE');
  async function rejected(operation,code){
    await db.query('SAVEPOINT expected_error');
    try{await assert.rejects(operation,e=>e.code===code);}
    finally{await db.query('ROLLBACK TO SAVEPOINT expected_error');await db.query('RELEASE SAVEPOINT expected_error');}
  }
  await rejected(()=>db.query("SELECT * FROM npay_private.dashboard_mobile_document($1,$2,$3,'front')",[admin.id,createHash('sha256').update('invalid-fixture-token').digest(),randomUUID()]),'42501');
  await rejected(()=>db.query('SELECT * FROM npay.kyc_documents'),'42501');
  console.log('PASS account runtime rejects direct KYC evidence access; customer registration uses the current persisted command');
  const requestId=randomUUID();
  // Synthetic-only identity and image payloads. The endpoint validates image signatures;
  // these short fixtures are never decoded as photographs and the transaction is rolled back.
  const png=label=>Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.from('NPAY SYNTHETIC '+label)]).toString('base64');
  const body={consent:true,profile:{name:'Synthetic KYC Customer',phone:'+971500000001',emiratesId:'784000000000001',
    nationality:'ZZ',residence:'ZZ',dateOfBirth:'1990-01-01',issueDate:'2020-01-01',expiryDate:'2099-01-01',
    address:'Synthetic test address',occupation:'Synthetic test'},front:png('FRONT'),back:png('BACK')};
  await assert.rejects(()=>api.register(mkReq({...body,profile:{...body.profile,emiratesId:'REAL_IDENTIFIERS_DISABLED'}},requestId)),e=>e.getStatus()===400);
  await assert.rejects(()=>api.register(mkReq({...body,back:body.front},requestId)),e=>e.getStatus()===400);
  await assert.rejects(()=>api.register(mkReq({...body,approved:true},requestId)),e=>e.getStatus()===400);
  await db.query('SAVEPOINT customer_onboarding');
  const trialCustomer=await api.register(mkReq(body,requestId));
  await db.query('ROLLBACK TO SAVEPOINT customer_onboarding');
  const submitted=await api.register(mkReq(body,requestId));
  assert.equal(submitted.customerCode,trialCustomer.customerCode);
  assert.notEqual(submitted.customerId,trialCustomer.customerId);
  assert.deepEqual(await api.register(mkReq(body,requestId)),submitted);
  const owned=await api.read(mkReq({}),'customers');
  const newly=owned.items.find(r=>r.caseId===submitted.caseId);assert.ok(newly);assert.equal(newly.phoneVerified,false);
  const profile=(await db.query('SELECT profile_ciphertext,disputed_fields FROM npay_app.mobile_case_profiles WHERE case_id=$1',[submitted.caseId])).rows[0];
  assert.deepEqual(profile.disputed_fields,[]);
  assert.deepEqual((await api.read(mkReq({}),'transfers')).items,[]);
  await assert.rejects(()=>api.timeline(mkReq({}),randomUUID()),e=>e.getStatus()===404);
  assert.ok(!profile.profile_ciphertext.includes(Buffer.from(body.profile.emiratesId)));
  const bid=randomUUID(),recipient={version:0,route:'PHP_GCASH',walletRef:'+639000000001'};
  for(let n=0;n<2;n++)assert.equal((await api.saveBeneficiary(mkReq(recipient,bid),newly.id)).version,1);
  await assert.rejects(()=>api.saveBeneficiary(mkReq({...recipient,route:'BDT_BKASH'},bid),newly.id),e=>e.getStatus()===409);
  assert.equal((await api.saveBeneficiary(mkReq({...recipient,version:1,route:'BDT_BKASH'},bid),newly.id)).version,2);
  const listed=await api.beneficiaries(mkReq({}),newly.id);
  assert.equal(newly.displayName,body.profile.name);
  assert.equal(newly.customerCode,submitted.customerCode);
  assert.match(submitted.customerCode,/^CU-[0-9]{6,}$/);
  assert.equal(newly.id,submitted.customerId);
  assert.match((await db.query('SELECT agent_code FROM npay_app.accounts WHERE id=$1',[account])).rows[0].agent_code,/^AG-[0-9]{6,}$/);
  await rejected(()=>db.query("UPDATE npay_app.accounts SET agent_code='AG-999999' WHERE id=$1",[account]),'23514');
  const otherCustomer=await api.register(mkReq({...body,profile:{...body.profile,emiratesId:'784000000000002',phone:'+971500000002'},front:png('SECOND FRONT'),back:png('SECOND BACK')},randomUUID()));
  assert.equal(BigInt(otherCustomer.customerCode.slice(3)),BigInt(newly.customerCode.slice(3))+1n);
  assert.equal(listed.customerId,newly.id);
  assert.equal(listed.items[0].customerId,newly.id);
  assert.ok(!('walletCipher' in listed.items[0]));
  assert.deepEqual((await api.beneficiaries(mkReq({}),otherCustomer.customerId)).items,[]);
  const bid2=randomUUID();
  await api.saveBeneficiary(mkReq({...recipient,route:'BDT_BKASH',legalName:'Synthetic recipient',relationship:'Family',purpose:'Education'},bid2),otherCustomer.customerId);
  const secondList=await api.beneficiaries(mkReq({}),otherCustomer.customerId);
  assert.deepEqual(secondList.items.map(b=>b.id),[bid2]);
  assert.equal(secondList.items[0].legalName,'Synthetic recipient');
  assert.equal(secondList.items[0].maskedWallet.slice(-4),'0001');
  assert.deepEqual((await api.beneficiaries(mkReq({}),newly.id)).items.map(b=>b.id),[bid]);
  await assert.rejects(()=>api.saveBeneficiary(mkReq({...recipient,version:2},bid),otherCustomer.customerId),e=>[403,409].includes(e.getStatus()));
  await rejected(()=>db.query("INSERT INTO npay_app.mobile_wallet_drafts(id,account_id,customer_id,beneficiary_id,amount_minor,beneficiary_version,route) VALUES ($1,$2,$3,$4,100,2,'BDT_BKASH')",[randomUUID(),account,otherCustomer.customerId,bid]),'23503');
  console.log('PASS permanent agent and customer codes, same-name customers, isolated recipient lists, cross-customer edit and draft denied');
  assert.equal(listed.items[0].version,2);assert.equal(listed.items[0].editable,true);
  await db.query("INSERT INTO npay_app.accounts(id,role,name,email,password_hash) VALUES($1,'agent','Synthetic peer',$2,'NO_PASSWORD_LOGIN')",[other,other+'@example.invalid']);
  const peerToken=randomBytes(32).toString('base64url');
  await db.query("INSERT INTO npay_app.sessions(token_digest,account_id,channel,expires_at) VALUES($1,$2,'mobile',now()+interval '5 minutes')",[createHash('sha256').update(peerToken).digest(),other]);
  const peerReq=body=>({...mkReq(body),get:name=>name==='Authorization'?'Bearer '+peerToken:undefined});
  const shared=(await api.read(peerReq({}),'customers')).items.find(row=>row.id===newly.id);
  assert.equal(shared?.displayName,body.profile.name);
  assert.equal(shared.caseId,undefined);
  const peerRecipients=(await api.beneficiaries(peerReq({}),otherCustomer.customerId)).items;
  assert.deepEqual(peerRecipients.map(row=>row.id),[bid2]);
  assert.equal(peerRecipients[0].editable,false);
  assert.equal(peerRecipients[0].legalName,'Synthetic recipient');
  const peerQuotes=new AgentRequestsController(scope);
  const peerSelection={customerId:newly.id,beneficiaryId:bid,revision:2,amountMinor:'100'};
  assert.equal((await peerQuotes.quote(peerReq(peerSelection))).customerEligible,false);
  await assert.rejects(peerQuotes.quote(peerReq({...peerSelection,customerId:otherCustomer.customerId})),e=>e.getStatus()===404);
  console.log('PASS second authenticated agent sees shared names and matching recipients, with private cases and KYC gates preserved');
  assert.equal((await api.language(mkReq({language:'ar'}))).language,'ar');
  assert.equal((await api.read(mkReq({}),'home')).language,'ar');
  const requests=new AgentRequestsController(scope),help=new AdminAgentSupportController(scope),access=new AgentAccessController(scope),adminAccess=new AdminAgentAccessController(scope);
  const quoteBody={customerId:newly.id,beneficiaryId:bid,amountMinor:'100',revision:2};
  await assert.rejects(requests.quote(mkReq({...quoteBody,customerId:otherCustomer.customerId})),e=>e.getStatus()===404);
  assert.equal((await requests.quote(mkReq(quoteBody))).route,'BDT_BKASH');
  assert.equal((await requests.quote(mkReq(quoteBody))).customerEligible,false);
  await assert.rejects(requests.quote(mkReq({...quoteBody,customerId:randomUUID()})),e=>e.getStatus()===404);
  await assert.rejects(requests.saveDraft(mkReq(quoteBody,randomUUID())),e=>e.getStatus()===409);
  const adminToken=randomBytes(32).toString('base64url');
  await db.query("INSERT INTO npay_app.sessions(token_digest,account_id,channel,expires_at) VALUES($1,$2,'admin',now()+interval '5 minutes')",[createHash('sha256').update(adminToken).digest(),admin.id]);
  const adminReq=body=>({body,path:'/v1/admin/agent-access',get:name=>name==='Cookie'?'npay_admin_session='+adminToken:undefined});
  class DirectoryModule {}
  Module({controllers:[AgentWorkspaceController,AdminWorkspaceController],
    providers:[{provide:'NPAY_ACCOUNT_POOL',useValue:scope}]})(DirectoryModule);
  const app=await NestFactory.create(DirectoryModule,{logger:false,abortOnError:false});
  try {
    await app.listen(0,'127.0.0.1');
    const base=await app.getUrl(),headers={Cookie:'npay_admin_session='+adminToken};
    for(const auth of [{},{Cookie:'npay_admin_session='+token}]){
      const denied=await fetch(base+'/v1/admin/workspace/customers',{headers:auth});
      assert.ok([401,403].includes(denied.status));
    }
    for(const section of ['customers','kyc']){
      const response=await fetch(base+'/v1/admin/workspace/'+section,{headers});
      assert.equal(response.status,200);
      const {items}=await response.json();
      assert.ok(items.length && items.every(row=>/^CU-[0-9]{6,}$/.test(row.customerCode)));
      assert.equal(response.headers.get('cache-control'),'no-store');
      if(section==='customers'){
        for(const id of [newly.id,otherCustomer.customerId]){
          const row=items.find(item=>item.id===id);
          assert.equal(row?.displayName,body.profile.name);
          assert.ok(['profile','phone','emiratesId','profile_ciphertext','address','dateOfBirth'].every(key=>!(key in row)));
        }
      }else assert.ok(items.every(row=>!('displayName' in row)));
      assert.ok(items.every(row=>!seedCustomers.includes(row.customerId) && !seedCustomers.includes(row.id) && row.id!==seedId('kyc')));
    }
    console.log('PASS admin-only customer names, no profile leakage, seed exclusion and consecutive serials');
    const denied=await fetch(base+'/v1/admin/workspace/customers/names',{method:'POST',
      headers:{...headers,Origin:'http://localhost:3000','Content-Type':'application/json'},
      body:JSON.stringify({operatorToken:randomBytes(32).toString('base64url'),caseIds:[submitted.caseId]})});
    assert.equal(denied.status,403);
    for(const [customerId,recipientId] of [[newly.id,bid],[otherCustomer.customerId,bid2]]){
      const response=await fetch(base+'/v1/mobile/workspace/customers/'+customerId+'/beneficiaries',
        {headers:{Authorization:'Bearer '+token}});
      assert.equal(response.status,200);
      const page=await response.json();
      assert.equal(page.customerId,customerId);
      assert.deepEqual(page.items.map(r=>r.id),[recipientId]);
    }
    console.log('PASS HTTP directory codes, restricted customer names and separate beneficiary lists');
  } finally {await app.close();}
  const ticket=randomUUID(),issue={description:'Synthetic local support test',category:'wallet'};
  assert.equal((await requests.support(mkReq(issue,ticket))).id,ticket);
  assert.equal((await requests.support(mkReq(issue,ticket))).id,ticket);
  await assert.rejects(requests.support(mkReq({...issue,description:'Changed description'},ticket)),e=>e.getStatus()===409);
  await assert.rejects(help.detail(mkReq({}),ticket),e=>e.getStatus()===403);
  assert.ok((await help.inbox(adminReq({}))).items.some(r=>r.id===ticket));
  assert.equal((await help.detail(adminReq({}),ticket)).description,issue.description);
  const agentEmail=account+'@example.invalid',privatePassword=randomBytes(20).toString('hex'),login=new AccountsController(scope);
  await login.onModuleInit();
  await access.requestRecovery(mkReq({email:agentEmail}));
  assert.ok((await adminAccess.recovery(adminReq({}))).items.some(r=>r.id===account));
  const issueAccess=purpose=>adminAccess.issue(adminReq({purpose,identityChecked:true,adminPassword:process.env.NPAY_ADMIN_PASSWORD}),account);
  const currentReference = () => adminAccess.current(adminReq({}),account);
  const verified = {purpose:'recovery',identityChecked:true,adminPassword:process.env.NPAY_ADMIN_PASSWORD};
  const fresh = randomUUID(), freshEmail = fresh+'@example.invalid';
  await db.query("INSERT INTO npay_app.accounts(id,role,name,email,password_hash) VALUES($1,'agent','Synthetic activation',$2,'NO_PASSWORD_LOGIN')",[fresh,freshEmail]);
  const preview = async () => (await adminAccess.current({...adminReq({}),query:{purpose:'activation'}},fresh)).activation;
  const setupBefore = await preview();
  assert.equal(setupBefore.wallet,null);
  const activation = {...verified,purpose:'activation',branchId:setupBefore.branches[0].id,limitMinor:'12345'};
  const issueFresh = body => adminAccess.issue(adminReq(body),fresh);
  await assert.rejects(issueFresh({...activation,identityChecked:false}), e=>e.getStatus()===400);
  await assert.rejects(issueFresh({...activation,adminPassword:'incorrect-fixture'}), e=>e.getStatus()===403);
  await assert.rejects(issueFresh({...activation,branchId:randomUUID()}), e=>e.getStatus()===400);
  await assert.rejects(issueFresh({...activation,limitMinor:'0'}), e=>e.getStatus()===400);
  const recoveryOnly = await issueFresh(verified);
  assert.equal((await summary(fresh)).wallet,null);
  await db.query('SAVEPOINT wallet_guard');
  await assert.rejects(db.query("UPDATE npay_app.agent_access_codes SET purpose='activation' WHERE account_id=$1",[fresh]),
    e=>e.code==='23514' && e.constraint==='agent_activation_wallet');
  await db.query('ROLLBACK TO SAVEPOINT wallet_guard');
  await assert.rejects(issueFresh(activation),e=>e.getStatus()===409);
  const request = {...activation,replaceId:recoveryOnly.issuance.id};
  // Exercise rollback after ledger insertion and before the replacement code is persisted.
  const failing = new AdminAgentAccessController({...scope,connect:async()=>{
    const client=await scope.connect();
    return {...client,query:(sql,values)=>{
      if(sql.startsWith('INSERT INTO npay_app.agent_access_codes'))throw Error('synthetic reference storage failure');
      return client.query(sql,values);
    }};
  }});
  await assert.rejects(failing.issue(adminReq(request),fresh),/synthetic reference storage failure/);
  assert.equal((await preview()).wallet,null);
  assert.equal((await adminAccess.current(adminReq({}),fresh)).issuance.id,recoveryOnly.issuance.id);
  const activated=await issueFresh(request);
  assert.equal(activated.wallet.status,'ACTIVE');
  assert.equal((await preview()).wallet.id,activated.wallet.id);
  await assert.rejects(issueFresh(request),e=>e.getStatus()===409);
  const reissued=await issueFresh({...verified,purpose:'activation',replaceId:activated.issuance.id});
  assert.equal(reissued.wallet.id,activated.wallet.id);
  const freshBody={purpose:'activation',email:freshEmail,password:privatePassword,reference:reissued.reference};
  await assert.rejects(access.redeem(mkReq({...freshBody,reference:activated.reference})),e=>e.getStatus()===400);
  assert.deepEqual(await access.redeem(mkReq(freshBody)),{updated:true,walletStatus:'ACTIVE'});
  const freshLogin=await login.login(mkReq({email:freshEmail,password:privatePassword}),{set(){}});
  const freshHome=await api.read({body:{},path:'/v1/mobile/workspace',get:n=>n==='Authorization'?'Bearer '+freshLogin.token:undefined},'home');
  assert.equal(freshHome.wallet.status,'ACTIVE');
  assert.equal(freshHome.wallet.availableMinor,'0');
  assert.equal(freshHome.wallet.reservedMinor,'0');
  const walletPage=await db.query('SELECT npay_private.dashboard_agent_wallets($1,ARRAY[$2::uuid],NULL,NULL) AS page',[admin.id,fresh]);
  assert.equal(walletPage.rows[0].page.items.length,1);
  assert.equal(walletPage.rows[0].page.items[0].limitMinor,'12345');
  console.log('PASS identity and password gates, scoped wallet settings, database activation guard, atomic rollback, replacement, mobile sign-in and one zero-balance AED wallet');
  assert.equal((await currentReference()).issuance,null);
  await assert.rejects(adminAccess.current(mkReq({}),account),e=>e.getStatus()===403);
  await assert.rejects(adminAccess.issue(adminReq({...verified,adminPassword:'incorrect-fixture'}),account),e=>e.getStatus()===403 && e.getResponse().code==='ADMIN_CONFIRMATION_FAILED');
  await assert.rejects(adminAccess.issue(adminReq({...verified,identityChecked:false}),account),e=>e.getStatus()===400);
  const first=await issueAccess('recovery');
  const observed=(await currentReference()).issuance;
  assert.deepEqual(Object.keys(observed).sort(),['expiresAt','id','issuedAt','purpose','status']);
  assert.equal(observed.id,first.issuance.id);
  assert.equal(observed.status,'ACTIVE');
  assert.match(first.reference,/^[A-Za-z0-9_-]{43}$/);
  const oldBody={reference:first.reference,email:agentEmail,password:privatePassword,purpose:'recovery'};
  await assert.rejects(issueAccess('recovery'),e=>e.getStatus()===409);
  const replaced=await adminAccess.issue(adminReq({...verified,replaceId:observed.id}),account);
  await assert.rejects(access.redeem(mkReq(oldBody)),e=>e.getStatus()===400);
  await assert.rejects(adminAccess.revoke(adminReq({...verified,issuanceId:observed.id}),account),e=>e.getStatus()===409);
  const revoke=()=>adminAccess.revoke(adminReq({...verified,issuanceId:replaced.issuance.id}),account);
  assert.equal((await revoke()).issuance.status,'REVOKED');
  await assert.rejects(revoke(),e=>e.getStatus()===409);
  await assert.rejects(adminAccess.issue(adminReq({...verified,replaceId:replaced.issuance.id}),account),e=>e.getStatus()===409);
  await assert.rejects(access.redeem(mkReq({...oldBody,reference:replaced.reference})),e=>e.getStatus()===400);
  const expired=await issueAccess('recovery');
  await db.query("UPDATE npay_app.agent_access_codes SET expires_at=clock_timestamp()-interval '1 second' WHERE account_id=$1",[account]);
  assert.equal((await currentReference()).issuance.status,'EXPIRED');
  await assert.rejects(access.redeem(mkReq({...oldBody,reference:expired.reference})),e=>e.getStatus()===400);
  const usable=await issueAccess('recovery');
  await assert.rejects(access.redeem(mkReq({...oldBody,purpose:'activation',reference:usable.reference})),e=>e.getStatus()===400);
  await access.redeem(mkReq({...oldBody,reference:usable.reference}));
  assert.equal((await currentReference()).issuance.status,'USED');
  assert.ok(!(await adminAccess.recovery(adminReq({}))).items.some(r=>r.id===account));
  assert.ok((await login.login(mkReq({email:agentEmail,password:privatePassword}),{set(){}})).token);
  await assert.rejects(access.security(mkReq({})),e=>e.getStatus()===401);
  console.log('PASS recovery queue, administrator reconfirmation, identity check, metadata privacy, exact replacement, revocation, expiry, one-time recovery and fresh sign-in');
  const invite=await issueAccess('activation');
  const redemption={reference:invite.reference,email:agentEmail,password:privatePassword,purpose:'activation'};
  await access.redeem(mkReq(redemption));
  await assert.rejects(access.redeem(mkReq(redemption)),e=>e.getStatus()===400);
  await assert.rejects(access.security(mkReq({})),e=>e.getStatus()===401);
  const signed=await login.login(mkReq({email:agentEmail,password:privatePassword}),{set(){}});
  const mobile=(body)=>({body,path:'/v1/mobile/agent-access',get:n=>n==='Authorization'?'Bearer '+signed.token:undefined});
  const setup=await access.enroll(mobile({password:privatePassword}));
  const setupKey=new URL(setup.otpauthUri).searchParams.get('secret');
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',bits=[...setupKey].map(c=>alphabet.indexOf(c).toString(2).padStart(5,'0')).join('');
  const hex=Buffer.from(bits.match(/.{8}/g).map(n=>parseInt(n,2))).toString('hex');
  const counter=Math.floor(Date.now()/30000)*30000;
  const firstCode=totp(hex,counter-30000);
  await access.confirm(mobile({code:firstCode}));assert.equal((await access.security(mobile({}))).enrolled,true);
  await assert.rejects(login.login(mkReq({email:agentEmail,password:privatePassword}),{set(){}}),e=>e.getStatus()===401);
  await assert.rejects(login.login(mkReq({email:agentEmail,password:privatePassword,code:firstCode}),{set(){}}),e=>e.getStatus()===401);
  const second=totp(hex,counter);
  assert.ok((await login.login(mkReq({email:agentEmail,password:privatePassword,code:second}),{set(){}})).token);
  await assert.rejects(login.login(mkReq({email:agentEmail,password:privatePassword,code:second}),{set(){}}),e=>e.getStatus()===401);
  const recovery=await issueAccess('recovery');
  await assert.rejects(access.redeem(mkReq({...redemption,purpose:'recovery',reference:recovery.reference})),e=>e.getStatus()===401);
  console.log('PASS scoped wallet quote review, KYC draft block, private support delivery, single-use invitation, session revocation and authenticator replay protection');
  console.log('PASS authenticated agent intake, signed kit, swapped-side rejection, encrypted revisions, beneficiary replay/update/scope and persisted language');
  console.log('PASS independent admin queue, two submitted sides, no verification claims, cross-agent isolation, preview authorization, and direct-read denial');
}finally {
  try{await db.query('ROLLBACK');}finally{db.release();await pool.end();}
}
