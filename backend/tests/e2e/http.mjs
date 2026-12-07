import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {totp,digest,canonical} from '../../packages/security/index.mjs';
const base='http://127.0.0.1:4100/v1';
const credentials=JSON.parse(await readFile(new URL('../../private/synthetic-identities.json',import.meta.url),'utf8'));
const suffix=Date.now().toString(),sessions={};
let assertions=0;
async function request(path,body,role,expected=200,key=crypto.randomUUID()){
  const response=await fetch(`${base}/${path}`,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(sessions[role]?{Authorization:`Bearer ${sessions[role]}`} :{}),'Idempotency-Key':key},...(body===undefined?{}:{body:JSON.stringify(body)})});const data=await response.json();assert.equal(response.status,expected,`${path}: ${JSON.stringify(data)}`);assertions++;return data;
}
for(const role of ['master','finance_maker','finance_checker','compliance','auditor']) {
  const p=credentials.find(p=>p.email===`${role}@npay.test`),challenge=await request('auth/challenge',{email:p.email});
  const result=await request('auth/login',{challengeId:challenge.challengeId,password:p.password,code:totp(p.mfaSecretHex)});sessions[role]=result.token;
}
const master='master',maker='finance_maker',checker='finance_checker',compliance='compliance';
const a=await request('admin/agents',{name:'Synthetic HTTP Agent',email:`agent-${suffix}@npay.test`,phone:`+999${suffix.slice(-10)}`,physicalEvidence:'SYNTH-PHYSICAL-HTTP',location:'Synthetic Dubai'},master);
await request(`compliance/agents/${a.id}/approve`,{},compliance);
const invite=await request(`admin/agents/${a.id}/activation-invites`,{},master);
await request('auth/activate',{activationToken:invite.activationToken,emailCode:invite.emailCode,phoneCode:invite.phoneCode,password:`Synthetic-chosen-${suffix}`,code:totp(invite.mfaSecretHex)});
const ch=await request('auth/challenge',{email:a.email});sessions.agent=(await request('auth/login',{challengeId:ch.challengeId,password:`Synthetic-chosen-${suffix}`,code:totp(invite.mfaSecretHex)})).token;
const backing=await request('treasury/funding',{amount:'200000',evidence:`SYNTH-BACKING-${suffix}`},maker);await request(`treasury/funding/${backing.id}/approve`,{},checker);
const allocation=await request('treasury/allocations',{agentId:a.id,amount:'100000',kind:'ALLOCATE'},maker);await request(`treasury/allocations/${allocation.id}/approve`,{},checker);await request(`treasury/allocations/${allocation.id}/post`,{},maker);assert.equal((await request('agent/wallet',undefined,'agent')).available,'100000');
const topup=await request('agent/top-up-requests',{amount:'20000'},'agent');assert.equal((await request('agent/wallet',undefined,'agent')).available,'100000');const intent=await request('treasury/allocations',{agentId:a.id,amount:topup.amount,kind:'ALLOCATE',topupId:topup.id},maker);await request(`treasury/allocations/${intent.id}/approve`,{},checker);await request(`treasury/allocations/${intent.id}/post`,{},maker);await request(`treasury/allocations/${intent.id}/post`,{},maker);
const c=await request('customers',{name:'Synthetic HTTP Customer',phone:`+999${suffix.slice(-9)}1`,consent:true},'agent');await request(`customers/${c.customerId}/verify-phone`,{code:c.syntheticTransport.phoneCode},'agent');
await request(`customers/${c.customerId}/identity`,{name:'Synthetic HTTP Customer',idNumber:`SYNTH-HTTP-${suffix}`,dob:'1990-01-01',nationality:'Synthetic',issueDate:'2025-01-01',expiryDate:'2030-01-01',address:'Synthetic address',residenceStatus:'Synthetic resident',countryOfBirth:'Synthetic',occupation:'Synthetic work',expectedActivity:'Synthetic remittance'},'agent');
for(const side of ['front','back'])await request(`customers/${c.customerId}/documents`,{side,fixture:`SYNTHETIC_ID_${side.toUpperCase()}`,quality:'PASS'},'agent');
await request(`customers/${c.customerId}/submit-kyc`,{},'agent');const customer=(await request('customers',undefined,compliance)).find(x=>x.id===c.customerId);await request(`compliance/customers/${c.customerId}/evidence`,{purpose:'Independent synthetic HTTP review'},compliance);await request(`compliance/customers/${c.customerId}/decisions`,{decision:'APPROVED',reason:'Both synthetic sides and manual evidence reviewed',reviewedRevision:customer.revision,discrepanciesResolved:true},compliance);
const receipts=[];
for(const route of ['BDT_BKASH','PHP_GCASH']) {
  const pricing=await request('pricing',{route,rateNumerator:route==='BDT_BKASH'?'3000':'1500',rateDenominator:'100',fee:'500',limit:'1000000',commissionBps:'1000'},maker);await request(`pricing/${pricing.id}/approve`,{},checker);
  const b=await request(`customers/${c.customerId}/beneficiaries`,{route,name:'Synthetic HTTP Recipient',wallet:'SYNTH-123456789'},'agent');const q=await request('quotes',{customerId:c.customerId,beneficiaryId:b.id,amount:'10000'},'agent');const p=await request('payments',{quoteId:q.id,evidence:`SYNTH-COLLECTION-${suffix}-${route}`},maker);
  const key=crypto.randomUUID(),body={quoteId:q.id,paymentId:p.id,consent:true,acceptedQuoteHash:digest(canonical(q))};const transfer=await request('transfers',body,'agent',200,key);assert.equal((await request('transfers',body,'agent',200,key)).id,transfer.id);
  let current=transfer;for(let attempt=0;attempt<20&&current.status!=='COMPLETED';attempt++){await new Promise(r=>setTimeout(r,1000));current=await request(`transfers/${transfer.id}`,undefined,'agent');}
  assert.equal(current.status,'COMPLETED');receipts.push(await request(`transfers/${transfer.id}/receipt`,undefined,'agent'));
}
const run=await request('reconciliation/runs',{},checker);assert.equal(run.status,'MATCHED');const wallet=await request('agent/wallet',undefined,'agent');assert.equal(wallet.available,'99000');assert.equal(wallet.reserved,'0');await request('treasury/balances',undefined,'agent',403);await request(`admin/agents/${a.id}/suspend`,{},master);await request('agent/wallet',undefined,'agent',401);
await mkdir('test-results',{recursive:true});await writeFile('test-results/http-e2e.json',JSON.stringify({assertions,agentId:a.id,topupId:topup.id,receipts,wallet,reconciliation:run},null,2));
console.log(`HTTP API + independent worker E2E passed: ${assertions} HTTP status assertions; two completed corridor receipts; AED 1,000 allocation + AED 200 top-up − AED 210 payout capacity = AED 990 available; reconciliation MATCHED; suspended session denied.`);
