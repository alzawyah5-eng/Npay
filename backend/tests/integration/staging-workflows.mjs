import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {totp} from '../../packages/security/index.mjs';

async function checkAgentMfa(request,mobile,email,password) {
  const security='agent-access/';
  const setup=async()=>new URL((await mobile(security+'enrollment',200,{password})).otpauthUri).searchParams.get('secret');
  const secret=await setup();
  const bits=[...secret].map(c=>'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5,'0')).join('');
  const key=Buffer.from(bits.match(/.{8}/g).map(b=>parseInt(b,2))).toString('hex');
  const enrollmentCode=totp(key,Date.now()-30000);
  await mobile(security+'confirm',200,{code:enrollmentCode});
  await request('mobile/login',401,{email,password});
  const second=await request('mobile/login',200,{email,password,code:totp(key),refreshSession:true});
  const fresh=totp(key,Date.now()+30000);
  await mobile(security+'disable',403,{password:'wrong',code:fresh});
  await mobile(security+'disable',401,{password,code:enrollmentCode});
  assert.equal((await mobile(security+'security',200)).enrolled,true);
  await mobile(security+'disable',200,{password,code:fresh});
  assert.equal((await mobile(security+'security',200)).enrolled,false);
  await request('mobile/refresh',401,{refreshToken:second.refreshToken});
  await mobile(security+'confirm',409,{code:fresh});
  const signed=await request('mobile/login',200,{email,password});
  await request('mobile/logout',200,{},signed.token);
  assert.notEqual(await setup(),secret);
  console.log('PASS: agent MFA enrollment, required code at login, disable reauthentication, session revocation, password-only login and new enrollment secret');
}

// The caller supplies an authenticated HTTPS client and a named test admin.
export async function exerciseWorkflows(request,adminPassword,operators) {
  const email='agent-'+randomUUID()+'@example.invalid', password=randomBytes(24).toString('hex');
  const pdf=Buffer.from('%PDF-1.4\n% Npay staging acceptance document\n'+' '.repeat(660000)+'\n%%EOF').toString('base64');
  const form={name:'NPAY STAGING TEST',email,password,mobile:'+12025550100',emiratesId:'784000000000000',
    nationality:'AE',idExpiry:'2035-01-01',address:'TEST ADDRESS',company:'TEST SHOP',licenseNumber:'TEST-LICENSE',
    licenseExpiry:'2035-01-01',businessAddress:'TEST ADDRESS',documents:{idFront:pdf,idBack:pdf,tradeLicense:pdf,agreement:pdf}};
  const {agent}=await request('admin/agent',201,form);
  assert.match(agent.agentCode,/^AG-\d{6,}$/);
  await request('admin/agent',409,form);
  assert((await request('admin/agents',200)).agents.some(a=>a.id===agent.id));
  const access='admin/agent-access/'+agent.id;
  const {activation}=await request(access+'/reference?purpose=activation',200);
  assert(activation.branches.length);
  const issue={purpose:'activation',identityChecked:true,branchId:activation.branches[0].id,limitMinor:'10000'};
  await request(access+'/issue',403,{...issue,adminPassword:'invalid'});
  const issued=await request(access+'/issue',200,{...issue,adminPassword});
  const nextPassword=randomBytes(24).toString('hex');
  await request('mobile/agent-access/redeem',200,{purpose:'activation',email,password:nextPassword,reference:issued.reference});
  const session=await request('mobile/login',200,{email,password:nextPassword,refreshSession:true,rememberDevice:true});
  const rotated=await request('mobile/refresh',200,{refreshToken:session.refreshToken});
  await request('mobile/refresh',401,{refreshToken:session.refreshToken});
  const token=rotated.token;
  const mobile=(route,status,body,key)=>request('mobile/'+route,status,body,token,key);
  await checkAgentMfa(request,mobile,email,nextPassword);
  assert.equal((await mobile('workspace/home',200)).wallet.status,'ACTIVE');
  await mobile('workspace/language',200,{language:'en'});
  const ref=randomUUID();
  const customer={consent:true,profile:{name:'NPAY STAGING CUSTOMER',phone:'+12025550100',
    emiratesId:'784000000000001',nationality:'AE',residence:'AE',dateOfBirth:'1990-01-01',
    issueDate:'2025-01-01',expiryDate:'2035-01-01',address:'REAL TEST ADDRESS',occupation:'TESTING'},
    front:pdf,back:Buffer.from('%PDF-1.4\n% Npay staging back document\n'+' '.repeat(660000)+'\n%%EOF').toString('base64')};
  const registration=await mobile('workspace/customers',200,customer,ref);
  assert.equal((await mobile('workspace/customers',200,customer,ref)).caseId,registration.caseId);
  assert((await mobile('workspace/customers',200)).items.some(c=>c.caseId===registration.caseId));
  assert((await request('admin/workspace/kyc',200)).items.some(c=>c.id===registration.caseId));
  if(operators){
    const path='admin/workspace/kyc/'+registration.caseId+'/';
    const proof={operatorToken:operators.compliance};
    await request(path+'mobile-profile',403,{operatorToken:operators.checker});
    assert.match((await request(path+'mobile-profile',200,proof)).name,/^STAGING CUSTOMER /);
    for(const side of ['front','back'])assert.equal((await request(path+'mobile-document',200,{...proof,side})).mime,'image/png');
    const keys='profile_name profile_phone profile_emirates_id profile_nationality profile_residence profile_date_of_birth profile_issue_date profile_expiry_date profile_address profile_occupation front_document back_document government_id aml_review identity_match sanctions_screening phone_verification consent'.split(' ');
    const results=Object.fromEntries(keys.map(k=>[k,{result:'PASS',reason:'Synthetic evidence reviewed'}]));
    await request(path+'evidence',200,{...proof,results,reason:'Synthetic review',idempotencyKey:randomUUID()});
    const active=(await request('admin/workspace/kyc',200)).items.find(c=>c.id===registration.caseId);
    await request(path+'decision',201,{...proof,decision:'APPROVED',version:active.version,reason:'Reviewed staging fixture'});
    const customer=(await mobile('workspace/customers',200)).items.find(c=>c.caseId===registration.caseId);
    const catalogue=await mobile('finxplor/routes',200);
    const option=[...catalogue.options,...catalogue.estimateOptions].find(o=>['INR','PKR','BDT'].includes(o.currency));
    assert.ok(option);
    const recipientPath='finxplor/customers/'+customer.id+'/recipients', recipientKey=randomUUID();
    const details={optionId:option.optionId,legalName:'Synthetic recipient',reference:option.deliveryMethod==='UPI'?'fixture@upi':'1234567890'};
    const recipient=await mobile(recipientPath,200,details,recipientKey);
    assert.equal(recipient.customerId,customer.id);
    assert.equal((await mobile(recipientPath,200,details,recipientKey)).id,recipient.id);
    await mobile(recipientPath,409,{...details,legalName:'Changed'},recipientKey);
    for(const suffix of ['', '?optionId='+option.optionId]){
      const directory=await mobile(recipientPath+suffix,200);
      assert.ok(directory.items.some(r=>r.id===recipient.id&&r.optionId===option.optionId&&r.maskedReference==='•••• '+details.reference.slice(-4)));
      assert.ok(!JSON.stringify(directory).includes(details.reference));
    }
    const beneficiary=await mobile('workspace/customers/'+customer.id+'/beneficiaries',200,{route:'BDT_BKASH',walletRef:'12025550100',version:0},randomUUID());
    assert((await mobile('workspace/customers/'+customer.id+'/beneficiaries',200)).items.some(b=>b.id===beneficiary.id && b.customerId===customer.id));
    await request('admin/finxplor/pricing',200,{currency:'BDT',baseCurrency:'AED',expectedRevision:0,source:'MANUAL',minutes:60,rate:'30',requestId:randomUUID()});
    const quote=await mobile('agent-requests/wallet-quotes',200,{customerId:customer.id,beneficiaryId:beneficiary.id,amountMinor:'100',revision:beneficiary.version},randomUUID());
    for(const stage of ['CONSENT_SIMULATED','PAYMENT_SIMULATED','SIMULATION_COMPLETE'])
      assert.equal((await mobile('agent-requests/wallet-quotes/'+quote.quote.reference+'/steps',200,{stage})).quote.stage,stage);
  }
  await mobile('workspace/customers',403,{});
  await mobile('workspace/customers/phone-code',403,{});
  const {id:topup}=await mobile('top-ups',200,{amountMinor:'100',document:pdf},randomUUID());
  assert((await mobile('workspace/topups',200)).items.some(r=>r.id===topup));
  await request('admin/workspace/topups/'+topup+'/receipt',200);
  await request('admin/workspace/topups/'+topup+'/reject',201,{version:1,reason:'Synthetic acceptance test'});
  if(operators){
    const second=await mobile('top-ups',200,{amountMinor:'500',document:pdf},randomUUID());
    const path='admin/workspace/topups/'+second.id+'/';
    await request(path+'receipt',200);
    const reviewedReceiptDigest=createHash('sha256').update(Buffer.from(pdf,'base64')).digest('hex');
    async function current(){return (await request('admin/workspace/topups',200)).items.find(r=>r.id===second.id).version;}
    await request(path+'prepare',201,{version:await current(),reviewedReceiptDigest,operatorToken:operators.checker});
    await request(path+'approve',403,{version:await current(),reviewedReceiptDigest,operatorToken:operators.checker});
    await request(path+'approve',201,{version:await current(),reviewedReceiptDigest,operatorToken:operators.checker});
    const {snapshot}=await request(path+'evidence',200);
    await request(path+'post',201,{version:await current(),reviewedReceiptDigest,reviewedSnapshotId:snapshot.id,operatorToken:operators.checker});
    assert.equal((await mobile('workspace/home',200)).wallet.availableMinor,'500');
    console.log('PASS: independent operator proofs, KYC decision, beneficiary, published AED rate, simulated transfer, and posted mock wallet funding');
  }
  await mobile('agent-requests/support',200,{category:'account',description:'Synthetic staging support test'},randomUUID());
  const {options}=await mobile('finxplor/routes',200);
  const chosen=options.find(o=>o.currency==='BDT');
  const input={currency:'BDT',optionId:chosen.optionId,amountMinor:'100'};
  await mobile('finxplor/estimates',200,input);
  const draft=await mobile('finxplor/drafts',200,{...input,senderFixture:'TEST-SENDER',recipientFixture:'TEST-RECIPIENT'},randomUUID());
  await request('admin/finxplor/drafts/'+draft.id+'/review',200,{decision:'REVIEWED'});
  await mobile('finxplor/drafts/'+draft.id+'/submit',403,{});
  await request('admin/payout-verification',403,{});
  await mobile('logout',200,{});
  await mobile('me',401);
  await request('mobile/refresh',401,{refreshToken:rotated.refreshToken});
  console.log('PASS: 3.52 MB agent enrollment, duplicate rejection, wallet activation, mobile sign-in/refresh, synthetic KYC submission and queue, top-up/receipt/rejection, support, mock estimate/draft/review, live-action blocks and logout');
}
