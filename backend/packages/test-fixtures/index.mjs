import { Domain,initialState } from '../domain/index.mjs';
export const time=Date.parse('2026-11-30T08:00:00Z');
export const keys={encryptionKey:'11'.repeat(32),lookupKey:'22'.repeat(32),webhookKey:'33'.repeat(32)};
export function fixture(keyConfig=keys) {
  const state=initialState(time),d=new Domain(state,keyConfig,time);
  const maker={id:'maker',role:'finance_checker',mfaAt:time};
  const staff={master:{id:'master',role:'master',mfaAt:time},maker,checker:{id:'checker',role:'finance_checker',mfaAt:time},compliance:{id:'compliance',role:'compliance',mfaAt:time},auditor:{id:'auditor',role:'auditor',mfaAt:time}};
  const a=d.createAgent(staff.master,{name:'Synthetic Agent A',email:'agent-a@npay.test',phone:'+999123456789',physicalEvidence:'SYNTH-CONTRACT-A',location:'Synthetic Dubai'},'agent-create-a');
  a.status='ACTIVE';
  const agent={id:'agent-a',role:'agent',agentId:a.id,mfaAt:time};
  const f=d.backing(staff.maker,{amount:'1000000',evidence:'SYNTH-BACKING'},'backing-create');d.approveBacking(staff.checker,f.id);
  const allocation=d.allocation(staff.maker,{agentId:a.id,amount:'100000',kind:'ALLOCATE'},'allocation-create');d.approveAllocation(staff.checker,allocation.id);d.postAllocation(staff.maker,allocation.id);
  for(const route of ['BDT_BKASH','PHP_GCASH']) {const p=d.pricing(staff.maker,{route,rateNumerator:route==='BDT_BKASH'?'3000':'1500',rateDenominator:'100',fee:'500',limit:'1000000',commissionBps:'1000'},`pricing-${route}`);d.approvePricing(staff.checker,p.id);}
  return {d,state,staff,agent,a};
}
export function customer(f,suffix='1') {
  const {d,staff,agent}=f;
  const result=d.registerCustomer(agent,{name:`Synthetic Customer ${suffix}`,phone:`+99912345678${suffix}`,consent:true},`customer-create-${suffix}`);
  d.verifyPhone(agent,result.customerId,result.syntheticTransport.phoneCode);
  d.identity(agent,result.customerId,{idNumber:`SYNTH-ID-${suffix}`,name:`Synthetic Customer ${suffix}`,dob:'1990-01-01',nationality:'Synthetic',issueDate:'2025-01-01',expiryDate:'2030-01-01',address:'Synthetic address',residenceStatus:'Synthetic resident',countryOfBirth:'Synthetic country',occupation:'Synthetic work',expectedActivity:'Synthetic remittance'});
  for(const side of ['front','back'])d.document(agent,result.customerId,{side,fixture:`SYNTHETIC_ID_${side.toUpperCase()}`,quality:'PASS'});
  d.submitKyc(agent,result.customerId);const c=d.s.customers.find(c=>c.id===result.customerId);d.review(staff.compliance,c.id,{decision:'APPROVED',reason:'Synthetic evidence checked',reviewedRevision:c.revision,discrepanciesResolved:true});return c;
}
export function prepared(f,route='BDT_BKASH',suffix='1',amount='10000') {
  const c=customer(f,suffix),b=f.d.beneficiary(f.agent,c.id,{route,name:'Synthetic Recipient',wallet:'SYNTH-123456789'},`beneficiary-${suffix}`);
  const q=f.d.quote(f.agent,{customerId:c.id,beneficiaryId:b.id,amount},`quote-create-${suffix}`);
  const p=f.d.payment(f.staff.maker,{quoteId:q.id,evidence:`SYNTH-COLLECTION-${suffix}`},`payment-create-${suffix}`);return {c,b,q,p};
}
