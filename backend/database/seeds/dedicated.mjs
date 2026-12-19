import {createHash,createHmac} from 'node:crypto';
import {encrypt} from '../../packages/security/index.mjs';

export function id(label){
  const h=createHash('sha256').update('npay-synthetic/'+label).digest('hex');
  return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20,32)].join('-');
}
export async function seed(client){
  const org=id('org'),agent=id('A'),agent2=id('B'),maker=id('checker-maker'),checker=id('checker'),operator=id('operator');
  const customer=id('customer'),kyc=id('kyc'),provider=id('provider');
  const key=process.env.NPAY_ENCRYPTION_KEY;
  if(!/^[a-f0-9]{64}$/.test(key??''))throw new Error('Private encryption key required');
  const digest=x=>createHash('sha256').update(x).digest();
  const sealed=x=>Buffer.from(encrypt(x,key));
  async function insert(table,values){
    const columns=Object.keys(values);
    await client.query('INSERT INTO npay.'+table+' ('+columns.join(',')+') VALUES ('+columns.map((_,i)=>'$'+(i+1)).join(',')+')',Object.values(values));
  }
  const orgRow=(label)=>({id:id(label),organization_id:org});
  const scoped=(label)=>({...orgRow(label),agent_id:agent});
  const ev=(label,actor=maker)=>({actor_id:actor,source:'MOCK_LOCAL',digest:digest(label)});
  await insert('organizations',{id:org,name:'Synthetic Npay'});
  await insert('branches',{...orgRow('branch'),name:'Synthetic branch',country:'AE'});
  for(const code of ['A','B'])await insert('agents',{...orgRow(code),branch_id:id('branch'),code,status:'ACTIVE',limit_minor:'1000000'});
  for(const role of ['master','checker','checker-maker','compliance','worker','reconciler','auditor','operator','operator2']){
    const agentId=role==='operator'?agent:role==='operator2'?agent2:null;
    const principalRole=role==='checker-maker'?'checker':role;
    await insert('principals',{...orgRow(role),subject:'synthetic:'+role,role:agentId?'agent':principalRole,agent_id:agentId});
  }
  await insert('customers',{...scoped('customer'),uin:id('uin'),actor_id:operator,encrypted_profile:sealed({name:'Synthetic fixture'}),key_version:1,dedup_version:1,identifier_hmac:createHmac('sha256',process.env.NPAY_LOOKUP_KEY).update('SYNTH-ID-A').digest(),phone_verified_at:new Date(),consent_at:new Date()});
  await insert('kyc_cases',{...scoped('kyc'),customer_id:customer,dob:'1990-01-01',issued_on:'2024-01-01',valid_until:'2099-01-01',status:'APPROVED',reviewer_id:id('compliance'),submitted_by:operator,verified_at:new Date(),screening_clear:true});
  for(const side of ['front','back'])await insert('kyc_documents',{...scoped(side),case_id:kyc,side,ciphertext:sealed('SYNTHETIC '+side+' - NOT AN ID'),quality_pass:true,key_version:1,...ev(side,operator)});
  for(const kind of ['GOVERNMENT','AML','OCR_REVIEW'])await insert('identity_checks',{...scoped(kind),case_id:kyc,kind,passed:true,...ev(kind,id('compliance'))});
  await insert('provider_accounts',{...orgRow('provider'),account_ref:'SYNTHETIC-ONLY',currency:'AED'});
  await insert('balance_snapshots',{...orgRow('snapshot'),provider_id:provider,available_minor:'200000',as_of:new Date(),settled_watermark:'0',...ev('snapshot')});
  await insert('funding_evidence',{...orgRow('funding'),amount_minor:'200000',checker_id:checker,verified_at:new Date(),...ev('funding')});
  for(const [code,agent_id] of [['CAPACITY_SOURCE',null],['TREASURY_AVAILABLE',null],['CAPACITY_CONSUMED',null],...['A','B'].flatMap(a=>['AGENT_AVAILABLE','AGENT_RESERVED'].map(c=>[c,id(a)]))])
    await insert('ledger_accounts',{...orgRow(code+(agent_id??'')),book:'CAPACITY',code,agent_id,currency:'AED'});
  await insert('topup_requests',{...scoped('topup'),actor_id:operator,amount_minor:'100000',status:'APPROVED'});
  await insert('allocations',{topup_id:id('topup'),...scoped('allocation'),amount_minor:'100000',kind:'ALLOCATE',status:'APPROVED',maker_id:maker,checker_id:checker});
  await insert('allocations',{...scoped('recover'),amount_minor:'65000',kind:'RECOVER',status:'APPROVED',maker_id:maker,checker_id:checker});
  for(const code of ['OPENING_EQUITY','PROVIDER_CASH','PAYOUT_EXPENSE'])await insert('ledger_accounts',{...orgRow(code),book:'SETTLEMENT',code,currency:'AED'});
  await insert('provider_statements',{...orgRow('openingStatement'),provider_id:provider,statement_ref:'SYNTH-OPENING',direction:'CREDIT',currency:'AED',amount_minor:'200000',booked_at:new Date(),...ev('openingStatement')});
  await insert('customers',{...orgRow('unverified'),agent_id:agent2,uin:id('uin2'),actor_id:id('operator2'),encrypted_profile:sealed('SYNTHETIC UNVERIFIED'),key_version:1,dedup_version:1,identifier_hmac:createHmac('sha256',process.env.NPAY_LOOKUP_KEY).update('SYNTH-ID-B').digest()});
  for(const route of ['BDT_BKASH','PHP_GCASH']){
    const rate=route==='BDT_BKASH'?30:15;
    await insert('beneficiaries',{...scoped('ben'+route),customer_id:customer,encrypted_wallet:sealed('SYNTH-WALLET'),key_version:1,route});
    await insert('beneficiary_versions',{...scoped('rev'+route),beneficiary_id:id('ben'+route),revision:1,encrypted_wallet:sealed('SYNTH-WALLET'),key_version:1,route,...ev('revision'+route,operator)});
    await insert('provider_capabilities',{...orgRow('cap'+route),provider_id:provider,route,revision:1,approved_at:new Date(),...ev('cap'+route,checker)});
    await insert('policies',{...orgRow('pol'+route),route,maker_id:maker,checker_id:checker,rate:String(rate),fee_minor:'500',commission_factor:'0.10',limit_minor:'1000000',approved_at:new Date()});
    await insert('quotes',{...scoped('q'+route),customer_id:customer,case_id:kyc,beneficiary_id:id('ben'+route),beneficiary_version:1,policy_id:id('pol'+route),send_minor:'60000',fee_minor:'500',total_minor:'60500',receive_minor:(60000n*BigInt(rate)).toString(),target_currency:route.slice(0,3),expires_at:new Date(Date.now()+180000)});
    await insert('settlement_mappings',{...orgRow('map'+route),quote_id:id('q'+route),provider_id:provider,checker_id:checker,currency:'AED',expected_debit_minor:'60500',approved_at:new Date(),...ev('map'+route)});
    await insert('payment_evidence',{...scoped('pay'+route),quote_id:id('q'+route),amount_minor:'60500',verified:true,...ev('pay'+route)});
    await insert('consents',{...scoped('consent'+route),quote_id:id('q'+route),...ev('consent'+route,operator)});
    await insert('transfers',{...scoped(route),quote_id:id('q'+route),created_by:operator,status:'PAYMENT_VERIFIED'});
  }
}
