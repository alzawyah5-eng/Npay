import { randomUUID } from 'node:crypto';
import { token,digest,canonical,keyed,passwordHash,passwordMatches,encrypt,decrypt,validTotp,enrollmentUri } from '../security/index.mjs';
import { verifySyntheticIdentity } from '../identity-verification/index.mjs';
import { MockPhotonPay } from '../provider-photonpay/index.mjs';
export class Fault extends Error { constructor(message,status=400) { super(message); this.status=status; } }
export function ensure(condition,message,status=400) { if(!condition) throw new Fault(message,status); }
export function minor(value) { ensure(typeof value==='string' && /^[1-9][0-9]{0,11}$/.test(value),'Amount must be a positive integer minor-unit string'); return BigInt(value); }
const id=()=>randomUUID();
export function initialState(now=Date.now()) { return {version:1,principals:[],sessions:[],invites:[],agents:[],customers:[],documents:[],beneficiaries:[],policies:[],quotes:[],payments:[],transfers:[],topups:[],allocations:[],funding:[],balances:{treasury:'0',consumed:'0',backing:'0'},journals:[],outbox:[],inbox:[],audit:[],reconciliations:[],commissions:[],settlements:[],idempotency:{},challenges:[],frozen:false,provider:{opening:'0',asOf:now,orders:{}}}; }
export class Domain {
  constructor(state,keys,now=Date.now()) {this.s=state;this.keys=keys;this.now=now;}
  event(actor,action,object) { this.s.audit.push({id:id(),at:this.now,actor:actor?.id||'system',action,object}); }
  notify(agentId,message,reference) {this.s.notifications||=[];const n={id:id(),agentId,message,reference,status:'QUEUED',at:this.now};this.s.notifications.push(n);this.s.outbox.push({id:id(),kind:'NOTIFY',notificationId:n.id,transferId:null,status:'PENDING',attempts:0,at:this.now});}
  role(actor,...roles) { ensure(actor && roles.includes(actor.role),'Forbidden',403); if(actor.role==='agent') ensure(this.agent(actor.agentId).status==='ACTIVE','Agent is not active',403); }
  step(actor) { ensure(actor.mfaAt && this.now-actor.mfaAt<300000,'Recent MFA required',403); }
  agent(agentId) { const a=this.s.agents.find(a=>a.id===agentId);ensure(a,'Agent not found',404);return a; }
  owned(actor,item) { ensure(item,'Not found',404); if(actor.role==='agent') {this.role(actor,'agent');ensure(item.agentId===actor.agentId,'Not found',404);} return item; }
  customer(actor,customerId) { return this.owned(actor,this.s.customers.find(c=>c.id===customerId)); }
  once(actor,key,payload,fn) {
    ensure(typeof key==='string' && key.length>=8 && key.length<=128,'Idempotency-Key required (8–128 characters)');
    const scope=`${actor.id}:${key}`, hash=digest(canonical(payload)),old=this.s.idempotency[scope];
    if(old) {ensure(old.hash===hash,'Idempotency key payload conflict',409);return structuredClone(old.result);}
    const result=fn();this.s.idempotency[scope]={hash,result:structuredClone(result)};return result;
  }
  journal(reference,lines,actor) {
    ensure(!this.s.journals.some(j=>j.reference===reference),'Journal already posted',409);
    ensure(lines.reduce((sum,l)=>sum+BigInt(l.delta),0n)===0n,'Unbalanced journal');
    for(const line of [...lines].sort((a,b)=>a.account.localeCompare(b.account))) {
      const next=BigInt(this.s.balances[line.account]||'0')+BigInt(line.delta);
      ensure(line.account==='backing' || line.account.endsWith(':expense') || next>=0n,'Insufficient capacity',409);this.s.balances[line.account]=next.toString();
    }
    const j={id:id(),reference,currency:'AED',lines,at:this.now,actor:actor.id};this.s.journals.push(j);this.event(actor,'journal.posted',j.id);return j;
  }
  fresh() {
    ensure(!this.s.frozen,'Reconciliation freeze',409);
    ensure(this.now-this.s.provider.asOf<=300000,'Stale provider backing',409);
    ensure(this.s.funding.some(f=>f.status==='POSTED'&&this.now-f.verifiedAt<=86400000),'Missing or stale verified backing',409);
    const held=Object.entries(this.s.balances).filter(([key])=>key==='treasury'||key.endsWith(':available')||key.endsWith(':reserved')).reduce((sum,[,v])=>sum+BigInt(v),0n);
    ensure(held<=BigInt(new MockPhotonPay(this.s.provider).getBalanceSnapshot().minor),'Insufficient external backing',409);
  }
  authenticate(sessionToken) {
    const session=this.s.sessions.find(s=>s.hash===digest(sessionToken||''));ensure(session&&!session.revoked&&session.expiresAt>this.now,'Authentication required',401);
    const p=this.s.principals.find(p=>p.id===session.principalId);ensure(p&&!p.disabled,'Authentication required',401);
    const actor={id:p.id,name:p.name,role:p.role,agentId:p.agentId,mfaAt:session.mfaAt,sessionId:session.id};
    if(actor.role==='agent')this.role(actor,'agent');return actor;
  }
  challenge(email) {
    const p=this.s.principals.find(p=>p.email===email&&!p.disabled);ensure(p,'Invalid credentials',401);
    const challenge={id:id(),principalId:p.id,expiresAt:this.now+300000,attempts:0,used:false};this.s.challenges.push(challenge);return {challengeId:challenge.id};
  }
  login(input) {
    const ch=this.s.challenges.find(c=>c.id===input.challengeId);ensure(ch&&!ch.used&&ch.expiresAt>this.now&&ch.attempts<5,'Invalid or expired challenge',401);ch.attempts++;
    const p=this.s.principals.find(p=>p.id===ch.principalId);
    ensure(passwordMatches(input.password,p.password)&&validTotp(decrypt(p.mfa,this.keys.encryptionKey),input.code,this.now),'Invalid credentials',401);
    if(p.role==='agent')ensure(this.agent(p.agentId).status==='ACTIVE','Agent is not active',403);
    ensure(p.lastTotpStep!==Math.floor(this.now/30000),'MFA code already used',401);p.lastTotpStep=Math.floor(this.now/30000);ch.used=true;
    const raw=token();this.s.sessions.push({id:id(),hash:digest(raw),principalId:p.id,expiresAt:this.now+1800000,mfaAt:this.now});this.event(p,'session.created',p.id);
    return {token:raw,expiresAt:this.now+1800000,principal:{id:p.id,name:p.name,role:p.role,agentId:p.agentId}};
  }
  createAgent(actor,input,key) {
    this.role(actor,'master');this.step(actor);
    return this.once(actor,key,{command:'agent',...input},()=>{
      ensure(input.name?.startsWith('Synthetic ')&&input.email?.endsWith('@npay.test')&&/^\+999\d{8,12}$/.test(input.phone),'Only synthetic names, @npay.test email and +999 phone are accepted');
      ensure(input.physicalEvidence&&input.location,'Physical onboarding evidence and location required');ensure(!this.s.principals.some(p=>p.email===input.email)&&!this.s.agents.some(a=>a.email===input.email),'Contact already exists',409);
      const a={id:id(),name:input.name,email:input.email,phone:input.phone,physicalEvidence:input.physicalEvidence,location:input.location,maker:actor.id,status:'ONBOARDING_REVIEW',limit:'1000000',routes:['BDT_BKASH','PHP_GCASH']};this.s.agents.push(a);
      this.s.balances[`${a.id}:available`]='0';this.s.balances[`${a.id}:reserved`]='0';this.event(actor,'agent.created',a.id);return a;
    });
  }
  approveAgent(actor,agentId) {this.role(actor,'compliance');this.step(actor);const a=this.agent(agentId);ensure(a.maker!==actor.id&&a.status==='ONBOARDING_REVIEW','Independent onboarding review required');a.status='APPROVED';this.event(actor,'agent.approved',a.id);return a;}
  invite(actor,agentId) {
    this.role(actor,'master');this.step(actor);const a=this.agent(agentId);ensure(a.status==='APPROVED','Onboarding approval required');
    const raw=token(),emailCode=token().slice(0,8),phoneCode=token().slice(0,8),mfa=token().slice(0,40);
    this.s.invites.filter(i=>i.agentId===a.id).forEach(i=>i.used=true);
    this.s.invites.push({id:id(),agentId:a.id,hash:digest(raw),emailHash:digest(emailCode),phoneHash:digest(phoneCode),mfa:encrypt(mfa,this.keys.encryptionKey),expiresAt:this.now+900000,used:false});a.status='INVITED';
    this.event(actor,'agent.invited',a.id);
    return {syntheticTransport:true,activationToken:raw,emailCode,phoneCode,mfaSecretHex:mfa,mfaEnrollmentUri:enrollmentUri(a.email,mfa),notice:'LOCAL MOCK DELIVERY ONLY. Real activation blocked pending IdP and verified contacts.'};
  }
  activate(input) {
    const i=this.s.invites.find(i=>i.hash===digest(input.activationToken||''));ensure(i&&!i.used&&i.expiresAt>this.now,'Invalid activation',401);
    ensure(digest(input.emailCode||'')===i.emailHash&&digest(input.phoneCode||'')===i.phoneHash,'Both contacts must be verified',401);
    ensure(validTotp(decrypt(i.mfa,this.keys.encryptionKey),input.code,this.now),'MFA enrollment required',401);
    const a=this.agent(i.agentId);ensure(a.status==='INVITED','Activation unavailable');
    const p={id:id(),name:a.name,email:a.email,role:'agent',agentId:a.id,password:passwordHash(input.password),mfa:i.mfa};this.s.principals.push(p);i.used=true;a.status='ACTIVE';a.contactsVerifiedAt=this.now;this.event(p,'agent.activated',a.id);return {status:a.status};
  }
  suspend(actor,agentId) {this.role(actor,'master');this.step(actor);const a=this.agent(agentId);a.status='SUSPENDED';this.s.sessions.filter(s=>this.s.principals.find(p=>p.id===s.principalId)?.agentId===a.id).forEach(s=>s.revoked=true);this.event(actor,'agent.suspended',a.id);return {status:a.status};}
  backing(actor,input,key) {
    this.role(actor,'finance_maker');this.step(actor);minor(input.amount);ensure(input.evidence?.startsWith('SYNTH-'),'Synthetic backing evidence required');
    return this.once(actor,key,{command:'backing',...input},()=>{ensure(!this.s.funding.some(f=>f.evidence===input.evidence),'Backing evidence already recorded',409);const f={id:id(),amount:input.amount,evidence:input.evidence,maker:actor.id,status:'REQUESTED'};this.s.funding.push(f);this.event(actor,'funding.requested',f.id);return f;});
  }
  approveBacking(actor,fundingId) {
    this.role(actor,'finance_checker');this.step(actor);const f=this.s.funding.find(f=>f.id===fundingId);ensure(f,'Funding not found',404);ensure(f.maker!==actor.id,'Self approval forbidden',403);if(f.status==='POSTED')return f;
    ensure(f.status==='REQUESTED','Invalid funding state');f.checker=actor.id;f.status='POSTED';f.verifiedAt=this.now;
    this.journal(`funding:${f.id}`,[{account:'treasury',delta:f.amount},{account:'backing',delta:`-${f.amount}`}],actor);
    this.s.provider.opening=(BigInt(this.s.provider.opening)+BigInt(f.amount)).toString();this.s.provider.asOf=this.now;return f;
  }
  topup(actor,input,key) {this.role(actor,'agent');minor(input.amount);return this.once(actor,key,{command:'topup',...input},()=>{const r={id:id(),agentId:actor.agentId,amount:input.amount,status:'REQUESTED',at:this.now};this.s.topups.push(r);this.event(actor,'topup.requested',r.id);return r;});}
  allocation(actor,input,key) {
    this.role(actor,'finance_maker');this.step(actor);minor(input.amount);const a=this.agent(input.agentId);ensure(a.status==='ACTIVE','Inactive agent');ensure(['ALLOCATE','RECOVER'].includes(input.kind),'Invalid allocation kind');
    if(input.topupId){const r=this.s.topups.find(r=>r.id===input.topupId);ensure(r&&r.status==='REQUESTED'&&r.agentId===a.id&&r.amount===input.amount,'Invalid top-up link');}
    return this.once(actor,key,{command:'allocation',...input},()=>{ensure(!input.topupId||!this.s.allocations.some(a=>a.topupId===input.topupId),'Top-up already has intent',409);const r={id:id(),agentId:a.id,amount:input.amount,kind:input.kind,topupId:input.topupId,maker:actor.id,status:'REQUESTED'};this.s.allocations.push(r);this.event(actor,'allocation.requested',r.id);return r;});
  }
  approveAllocation(actor,allocationId) {this.role(actor,'finance_checker');this.step(actor);const r=this.s.allocations.find(r=>r.id===allocationId);ensure(r,'Not found',404);ensure(r.maker!==actor.id,'Self approval forbidden',403);ensure(['REQUESTED','APPROVED','POSTED'].includes(r.status),'Invalid state');if(r.status==='REQUESTED'){r.status='APPROVED';r.checker=actor.id;this.event(actor,'allocation.approved',r.id);}return r;}
  postAllocation(actor,allocationId) {
    this.role(actor,'finance_maker','finance_checker');this.step(actor);const r=this.s.allocations.find(r=>r.id===allocationId);ensure(r,'Not found',404);if(r.status==='POSTED')return r;ensure(r.status==='APPROVED'&&r.checker!==r.maker,'Independent approval required');this.fresh();ensure(this.agent(r.agentId).status==='ACTIVE','Inactive agent');
    const available=`${r.agentId}:available`,source=r.kind==='ALLOCATE'?'treasury':available,target=r.kind==='ALLOCATE'?available:'treasury';
    this.journal(`allocation:${r.id}`,[{account:source,delta:`-${r.amount}`},{account:target,delta:r.amount}],actor);r.status='POSTED';if(r.topupId)this.s.topups.find(t=>t.id===r.topupId).status='POSTED';this.notify(r.agentId,'Internal allocation posted; this is not a customer receipt',r.id);return r;
  }
  registerCustomer(actor,input,key) {
    this.role(actor,'agent');ensure(input.consent===true&&input.name?.startsWith('Synthetic ')&&/^\+999\d{8,12}$/.test(input.phone),'Synthetic customer and consent required');
    return this.once(actor,key,{command:'customer',...input},()=>{const phoneDigest=keyed(input.phone,this.keys.lookupKey);ensure(!this.s.customers.some(c=>c.phoneDigest===phoneDigest),'Contact requires restricted duplicate review',409);
      const code=token().slice(0,8);const c={id:id(),agentId:actor.agentId,name:input.name,phoneDigest,privateData:encrypt({phone:input.phone},this.keys.encryptionKey),phoneCodeHash:digest(code),phoneCodeExpires:this.now+300000,phoneAttempts:0,phoneVerified:false,consentAt:this.now,status:'DRAFT',revision:1};this.s.customers.push(c);this.event(actor,'customer.created',c.id);return {customerId:c.id,syntheticTransport:{phoneCode:code}};});
  }
  verifyPhone(actor,customerId,code) {this.role(actor,'agent');const c=this.customer(actor,customerId);c.phoneAttempts++;ensure(c.phoneAttempts<=5&&c.phoneCodeExpires>this.now&&c.phoneCodeHash===digest(code||''),'Invalid phone verification');c.phoneVerified=true;delete c.phoneCodeHash;this.event(actor,'customer.phone_verified',c.id);return {verified:true};}
  identity(actor,customerId,input) {
    this.role(actor,'agent');const c=this.customer(actor,customerId);ensure(c.phoneVerified,'Phone verification required');
    ensure(input.idNumber?.startsWith('SYNTH-')&&input.name===c.name&&['dob','nationality','issueDate','expiryDate','address','residenceStatus','countryOfBirth','occupation','expectedActivity'].every(k=>typeof input[k]==='string'&&input[k].length>0),'Complete synthetic manual identity fields required');
    ensure(Date.parse(input.dob)<Date.parse(input.issueDate)&&Date.parse(input.issueDate)<=this.now&&Date.parse(input.expiryDate)>this.now,'Invalid identity dates');
    const idDigest=keyed(input.idNumber,this.keys.lookupKey);ensure(!this.s.customers.some(other=>other.id!==c.id&&other.idDigest===idDigest),'Identity requires restricted duplicate review',409);
    c.idDigest=idDigest;c.identity=encrypt(input,this.keys.encryptionKey);c.revision++;c.status='DRAFT';c.expiresAt=Date.parse(input.expiryDate);delete c.verification;delete c.review;this.event(actor,'kyc.identity_revised',c.id);return {id:c.id,revision:c.revision};
  }
  document(actor,customerId,input) {
    this.role(actor,'agent');const c=this.customer(actor,customerId);ensure(c.identity&&['front','back'].includes(input.side),'Manual data and valid document side required');
    // Accept only a tightly bounded synthetic fixture, never arbitrary real image bytes.
    ensure(input.fixture===`SYNTHETIC_ID_${input.side.toUpperCase()}`&&input.quality==='PASS','Only synthetic document fixtures with passing quality accepted');
    const d={id:id(),customerId:c.id,agentId:c.agentId,revision:c.revision,side:input.side,quality:'PASS',mime:'image/svg+xml',ciphertext:encrypt(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="360"><rect width="600" height="360" fill="#dde8f7"/><text x="30" y="70" font-size="24">SYNTHETIC ONLY — ${input.side}</text><text x="30" y="140">NOT AN IDENTITY DOCUMENT</text></svg>`,this.keys.encryptionKey),createdAt:this.now};
    this.s.documents=this.s.documents.filter(d=>!(d.customerId===c.id&&d.revision===c.revision&&d.side===input.side));this.s.documents.push(d);c.status='DRAFT';delete c.verification;delete c.review;this.event(actor,'kyc.document_uploaded',d.id);return {documentId:d.id,side:d.side,quality:d.quality};
  }
  readDocument(actor,documentId,purpose) {this.role(actor,'compliance');ensure(typeof purpose==='string'&&purpose.length>=10,'Review purpose required');const d=this.s.documents.find(d=>d.id===documentId);ensure(d,'Not found',404);this.event(actor,'document.accessed',d.id);return {mime:d.mime,content:decrypt(d.ciphertext,this.keys.encryptionKey)};}
  submitKyc(actor,customerId) {this.role(actor,'agent');const c=this.customer(actor,customerId);ensure(c.identity&&c.phoneVerified,'Identity and phone required');const docs=this.s.documents.filter(d=>d.customerId===c.id&&d.revision===c.revision);const verification=verifySyntheticIdentity(decrypt(c.identity,this.keys.encryptionKey),docs);ensure(verification.authentic,'Both synthetic sides required');const ocr=verification.ocr;delete verification.ocr;verification.reference=keyed(verification.reference,this.keys.lookupKey);c.verification=verification;c.ocr=encrypt(ocr,this.keys.encryptionKey);c.status='COMPLIANCE_REVIEW';c.submittedBy=actor.id;this.event(actor,'kyc.submitted',c.id);return {status:c.status,ocrSuggestions:ocr,requiresDiscrepancyReview:true};}
  review(actor,customerId,input) {this.role(actor,'compliance');this.step(actor);const c=this.customer(actor,customerId);ensure(c.status==='COMPLIANCE_REVIEW'&&c.submittedBy!==actor.id,'Independent review required');ensure(['APPROVED','CHANGES_REQUIRED','REJECTED','RESTRICTED'].includes(input.decision)&&input.reason?.length>=10,'Decision and reason required');ensure(input.reviewedRevision===c.revision&&input.discrepanciesResolved===true,'Current revision and discrepancy review required');ensure(c.verification?.authentic&&c.verification.sanctions==='CLEAR','Verification required');c.status=input.decision;c.review={actor:actor.id,at:this.now,revision:c.revision,reason:input.reason};this.event(actor,'kyc.decided',c.id);return {status:c.status};}
  beneficiary(actor,customerId,input,key) {this.role(actor,'agent');const c=this.customer(actor,customerId);ensure(['BDT_BKASH','PHP_GCASH'].includes(input.route)&&input.name?.startsWith('Synthetic ')&&/^SYNTH-\d{6,12}$/.test(input.wallet),'Synthetic beneficiary and supported route required');return this.once(actor,key,{command:'beneficiary',customerId,...input},()=>{const b={id:id(),customerId:c.id,agentId:actor.agentId,version:1,route:input.route,name:input.name,wallet:encrypt(input.wallet,this.keys.encryptionKey),maskedWallet:`••••${input.wallet.slice(-4)}`};this.s.beneficiaries.push(b);this.event(actor,'beneficiary.created',b.id);return {id:b.id,version:b.version,route:b.route,maskedWallet:b.maskedWallet};});}
  pricing(actor,input,key) {this.role(actor,'finance_maker');this.step(actor);ensure(['BDT_BKASH','PHP_GCASH'].includes(input.route),'Invalid route');minor(input.rateNumerator);minor(input.rateDenominator);minor(input.fee);minor(input.limit);ensure(/^\d{1,4}$/.test(input.commissionBps)&&BigInt(input.commissionBps)<=1000n,'Invalid commission policy');return this.once(actor,key,{command:'pricing',...input},()=>{const p={...input,id:id(),version:this.s.policies.length+1,maker:actor.id,status:'REQUESTED'};this.s.policies.push(p);this.event(actor,'pricing.requested',p.id);return p;});}
  approvePricing(actor,policyId) {this.role(actor,'finance_checker');this.step(actor);const p=this.s.policies.find(p=>p.id===policyId);ensure(p&&p.maker!==actor.id,'Independent pricing approval required');p.status='APPROVED';p.approvedAt=this.now;p.checker=actor.id;this.event(actor,'pricing.approved',p.id);return p;}
  quote(actor,input,key) {
    this.role(actor,'agent');const amount=minor(input.amount),c=this.customer(actor,input.customerId);ensure(c.status==='APPROVED'&&c.expiresAt>this.now,'Current approved KYC required');
    const b=this.owned(actor,this.s.beneficiaries.find(b=>b.id===input.beneficiaryId));ensure(b.customerId===c.id,'Beneficiary mismatch');const a=this.agent(actor.agentId);ensure(a.routes.includes(b.route)&&amount<=BigInt(a.limit),'Agent limit or corridor');
    const p=this.s.policies.filter(p=>p.route===b.route&&p.status==='APPROVED').at(-1);ensure(p&&amount<=BigInt(p.limit),'Approved pricing and limit required');
    return this.once(actor,key,{command:'quote',...input},()=>{const q={id:id(),agentId:a.id,customerId:c.id,customerRevision:c.revision,beneficiaryId:b.id,beneficiaryVersion:b.version,route:b.route,send:input.amount,fee:p.fee,total:(amount+BigInt(p.fee)).toString(),receive:((amount*BigInt(p.rateNumerator)+BigInt(p.rateDenominator)/2n)/BigInt(p.rateDenominator)).toString(),sourceCurrency:'AED',targetCurrency:b.route==='BDT_BKASH'?'BDT':'PHP',rateNumerator:p.rateNumerator,rateDenominator:p.rateDenominator,policyId:p.id,policyVersion:p.version,commissionBps:p.commissionBps,expiresAt:this.now+120000};this.s.quotes.push(q);this.event(actor,'quote.created',q.id);return q;});
  }
  payment(actor,input,key) {this.role(actor,'finance_maker');this.step(actor);const q=this.s.quotes.find(q=>q.id===input.quoteId);ensure(q&&q.expiresAt>this.now&&input.evidence?.startsWith('SYNTH-COLLECTION-'),'Independent synthetic collection evidence required');return this.once(actor,key,{command:'payment',...input},()=>{ensure(!this.s.payments.some(p=>p.evidenceHash===digest(input.evidence)),'Payment evidence already used',409);const p={id:id(),quoteId:q.id,amount:q.total,verifiedBy:actor.id,evidenceHash:digest(input.evidence),at:this.now,used:false,rail:'SYNTHETIC_COLLECTION'};this.s.payments.push(p);this.event(actor,'payment.verified',p.id);return p;});}
  transfer(actor,input,key) {
    this.role(actor,'agent');return this.once(actor,key,{command:'transfer',...input},()=>{
      this.fresh();const q=this.owned(actor,this.s.quotes.find(q=>q.id===input.quoteId));ensure(q.expiresAt>this.now,'Quote expired');ensure(input.consent===true&&input.acceptedQuoteHash===digest(canonical(q)),'Exact quote consent required');
      const c=this.customer(actor,q.customerId);ensure(c.status==='APPROVED'&&c.expiresAt>this.now&&c.revision===q.customerRevision,'KYC no longer valid');const b=this.s.beneficiaries.find(b=>b.id===q.beneficiaryId);ensure(b&&b.version===q.beneficiaryVersion,'Beneficiary changed');
      const p=this.s.payments.find(p=>p.id===input.paymentId);ensure(p&&!p.used&&p.quoteId===q.id&&p.amount===q.total&&p.verifiedBy!==actor.id,'Separately verified payment required');ensure(!this.s.transfers.some(t=>t.quoteId===q.id),'Quote already used',409);
      const a=this.agent(actor.agentId);ensure(a.routes.includes(q.route)&&BigInt(q.send)<=BigInt(a.limit),'Agent no longer eligible');
      const t={id:id(),agentId:actor.agentId,customerId:c.id,quoteId:q.id,paymentId:p.id,amount:q.total,status:'RESERVED',at:this.now,consentHash:input.acceptedQuoteHash,scenario:input.scenario||'success'};ensure(['success','unknown','no-debit'].includes(t.scenario),'Invalid synthetic scenario');t.reference=`NPAY-${t.id}`;
      this.journal(`reserve:${t.id}`,[{account:`${a.id}:available`,delta:`-${t.amount}`},{account:`${a.id}:reserved`,delta:t.amount}],actor);p.used=true;this.s.transfers.push(t);this.s.outbox.push({id:id(),transferId:t.id,kind:'SUBMIT',status:'PENDING',at:this.now,attempts:0});this.event(actor,'transfer.reserved',t.id);return t;
    });
  }
  workerTick() {
    const system={id:'worker'},provider=new MockPhotonPay(this.s.provider);
    for(const event of this.s.outbox.filter(e=>e.status==='PENDING')) {
      if(event.kind==='NOTIFY'){const n=this.s.notifications?.find(n=>n.id===event.notificationId);if(n){n.status='DELIVERED_TO_LOCAL_INBOX';n.deliveredAt=this.now;}event.status='DONE';event.attempts++;continue;}
      const t=this.s.transfers.find(t=>t.id===event.transferId);event.attempts++;
      // Global SQL transaction serializes worker claims. Reference is stable across restart.
      if(t.status==='RESERVED') {
        const c=this.s.customers.find(c=>c.id===t.customerId);
        if(this.agent(t.agentId).status!=='ACTIVE'||c?.status!=='APPROVED'||c.expiresAt<=this.now||this.s.frozen)continue;
        try{this.fresh();}catch{continue;}
        t.status='SUBMITTING';const order=provider.submitPayout(t.reference,t.amount,t.scenario);this.applyOutcome(t,order,system);
      }
      else if(['SUBMITTING','OUTCOME_UNKNOWN','PROVIDER_PENDING'].includes(t.status))this.applyOutcome(t,provider.queryPayout(t.reference),system);
      event.status=['COMPLETED','DEFINITELY_FAILED','RETURNED','REFUNDED'].includes(t.status)?'DONE':'PENDING';
    }
    this.s.provider.asOf=this.now;return {pending:this.s.outbox.filter(e=>e.status==='PENDING').length};
  }
  applyOutcome(t,order,actor) {
    if(['COMPLETED','DEFINITELY_FAILED','RETURNED','REFUNDED'].includes(t.status))return;
    if(order.status==='COMPLETED'&&order.debit===t.amount&&order.evidence) {
      this.journal(`consume:${t.id}`,[{account:`${t.agentId}:reserved`,delta:`-${t.amount}`},{account:'consumed',delta:t.amount}],actor);t.status='COMPLETED';t.evidence=order.evidence;t.completedAt=this.now;
      const q=this.s.quotes.find(q=>q.id===t.quoteId),amount=(BigInt(q.fee)*BigInt(q.commissionBps)/10000n).toString();
      const commission={id:id(),transferId:t.id,agentId:t.agentId,policyId:q.policyId,amount,status:'ACCRUED'};this.s.commissions.push(commission);
      if(amount!=='0')this.journal(`commission:${t.id}`,[{account:'commission:expense',delta:`-${amount}`},{account:`commission:${t.agentId}:payable`,delta:amount}],actor);
    } else if(order.status==='DEFINITELY_FAILED'&&order.debit==='0'&&order.evidence) {
      this.journal(`release:${t.id}`,[{account:`${t.agentId}:reserved`,delta:`-${t.amount}`},{account:`${t.agentId}:available`,delta:t.amount}],actor);t.status='DEFINITELY_FAILED';t.evidence=order.evidence;
    } else t.status='OUTCOME_UNKNOWN';this.event(actor,`transfer.${t.status.toLowerCase()}`,t.id);
  }
  webhook(input) {
    ensure(input.synthetic===true&&typeof input.eventId==='string'&&Math.abs(this.now-input.at)<300000,'Invalid synthetic event');
    const old=this.s.inbox.find(e=>e.id===input.eventId);if(old){ensure(old.hash===digest(JSON.stringify(input)),'Event payload conflict',409);return {duplicate:true};}
    const t=this.s.transfers.find(t=>t.reference===input.reference);ensure(t,'Unknown reference',404);
    // Status is queried from the durable mock provider; webhook assertions never move money.
    this.s.inbox.push({id:input.eventId,hash:digest(JSON.stringify(input)),at:this.now});this.applyOutcome(t,new MockPhotonPay(this.s.provider).queryPayout(t.reference),{id:'webhook'});return {received:true};
  }
  compensate(actor,transferId,input) {
    this.role(actor,'finance_maker');this.step(actor);const t=this.s.transfers.find(t=>t.id===transferId);ensure(t?.status==='COMPLETED','Only completed transfers can have a return/refund intent');ensure(input.evidence?.startsWith('SYNTH-RETURN-'),'Verified synthetic return evidence required');
    ensure(!this.s.commissions.some(c=>c.transferId===t.id&&c.status==='SETTLED'),'Settled commission recovery requires independent finance resolution');
    ensure(!t.compensation,'Existing compensation intent');t.compensation={id:id(),kind:input.kind==='REFUND'?'REFUND':'RETURN',maker:actor.id,evidence:input.evidence};this.event(actor,'compensation.requested',t.id);return t.compensation;
  }
  approveCompensation(actor,transferId) {
    this.role(actor,'finance_checker');this.step(actor);const t=this.s.transfers.find(t=>t.id===transferId);ensure(t?.compensation&&t.compensation.maker!==actor.id,'Independent compensation approval required');if(['RETURNED','REFUNDED'].includes(t.status))return t;
    ensure(t.status==='COMPLETED','Invalid compensation state');const o=this.s.provider.orders[t.reference];ensure(o&&o.debit===t.amount,'Original debit evidence required');o.debit='0';o.returnEvidence=t.compensation.evidence;
    this.journal(`compensate:${t.id}`,[{account:'consumed',delta:`-${t.amount}`},{account:`${t.agentId}:available`,delta:t.amount}],actor);t.status=t.compensation.kind==='REFUND'?'REFUNDED':'RETURNED';t.compensation.checker=actor.id;
    this.s.commissions.filter(c=>c.transferId===t.id).forEach(c=>{ensure(c.status!=='SETTLED','Settled commission recovery required');if(c.amount!=='0')this.journal(`commission-reversal:${t.id}`,[{account:`commission:${t.agentId}:payable`,delta:`-${c.amount}`},{account:'commission:expense',delta:c.amount}],actor);c.status='REVERSED';});this.event(actor,'transfer.compensated',t.id);return t;
  }
  settlement(actor,input,key) {
    this.role(actor,'finance_maker');this.step(actor);ensure(input.evidence?.startsWith('SYNTH-SETTLEMENT-'),'Verified synthetic settlement evidence required');
    return this.once(actor,key,{command:'settlement',...input},()=>{const c=this.s.commissions.find(c=>c.id===input.commissionId);ensure(c&&c.status==='ACCRUED'&&!this.s.settlements.some(s=>s.commissionId===c.id),'Unsettled accrual required');const s={id:id(),agentId:c.agentId,commissionId:c.id,amount:c.amount,maker:actor.id,evidence:input.evidence,status:'REQUESTED'};this.s.settlements.push(s);this.event(actor,'settlement.requested',s.id);return s;});
  }
  approveSettlement(actor,settlementId) {
    this.role(actor,'finance_checker');this.step(actor);const s=this.s.settlements.find(s=>s.id===settlementId);ensure(s&&s.maker!==actor.id,'Independent settlement approval required');if(s.status==='POSTED')return s;
    const c=this.s.commissions.find(c=>c.id===s.commissionId);ensure(c?.status==='ACCRUED','Current accrual required');
    if(s.amount!=='0')this.journal(`settlement:${s.id}`,[{account:`commission:${s.agentId}:payable`,delta:`-${s.amount}`},{account:`commission:${s.agentId}:settled`,delta:s.amount}],actor);c.status='SETTLED';s.status='POSTED';s.checker=actor.id;this.event(actor,'settlement.posted',s.id);return s;
  }
  identityEvidence(actor,customerId,purpose) {this.role(actor,'compliance');ensure(purpose?.length>=10,'Review purpose required');const c=this.customer(actor,customerId);ensure(c.identity,'No manual evidence',404);this.event(actor,'identity.accessed',c.id);return {revision:c.revision,manual:decrypt(c.identity,this.keys.encryptionKey),verification:c.verification,ocr:c.ocr?decrypt(c.ocr,this.keys.encryptionKey):null,ocrNotice:'Suggestions are unverified; independent review is required.'};}
  requestRecovery(actor,agentId,input) {
    this.role(actor,'master');this.step(actor);ensure(input.reason?.length>=10,'Physical recovery evidence and reason required');const a=this.agent(agentId);ensure(['ACTIVE','SUSPENDED'].includes(a.status),'Recovery unavailable');
    a.status='ONBOARDING_REVIEW';a.maker=actor.id;a.recoveryReason=input.reason;this.s.principals.filter(p=>p.agentId===a.id).forEach(p=>{p.disabled=true;this.s.sessions.filter(s=>s.principalId===p.id).forEach(s=>s.revoked=true);});this.event(actor,'agent.recovery_requested',a.id);return {agentId:a.id,status:a.status,next:'Independent compliance approval, new verified invitation, chosen password and MFA enrollment'};
  }
  reconcile(actor) {
    this.role(actor,'finance_checker','auditor');const items=[];
    const recomputed={};for(const j of this.s.journals){if(j.lines.reduce((sum,l)=>sum+BigInt(l.delta),0n)!==0n)items.push('UNBALANCED_JOURNAL');for(const l of j.lines)recomputed[l.account]=(BigInt(recomputed[l.account]||'0')+BigInt(l.delta)).toString();}
    for(const [account,value] of Object.entries(this.s.balances))if(BigInt(recomputed[account]||'0')!==BigInt(value))items.push(`PROJECTION:${account}`);
    const provider=new MockPhotonPay(this.s.provider);
    for(const t of this.s.transfers){const o=provider.queryPayout(t.reference);if(t.status==='COMPLETED'&&(o.debit!==t.amount||o.status!=='COMPLETED'))items.push(`DEBIT:${t.id}`);if(t.status==='OUTCOME_UNKNOWN')items.push(`UNRESOLVED:${t.id}`);}
    const expected=Object.entries(this.s.balances).filter(([a])=>a==='treasury'||a.endsWith(':available')||a.endsWith(':reserved')).reduce((sum,[,v])=>sum+BigInt(v),0n);
    if(expected!==BigInt(provider.getBalanceSnapshot().minor))items.push('EXTERNAL_BALANCE_MISMATCH');
    for(const order of provider.listStatementEntries())if(!this.s.transfers.some(t=>t.reference===order.reference))items.push(`ORPHAN_PROVIDER_ORDER:${order.reference}`);
    const run={id:id(),at:this.now,items,status:items.length?'BREAK':'MATCHED'};this.s.reconciliations.push(run);if(items.length)this.s.frozen=true;this.event(actor,'reconciliation.completed',run.id);return run;
  }
  wallet(actor) {this.role(actor,'agent');return {currency:'AED',available:this.s.balances[`${actor.agentId}:available`],reserved:this.s.balances[`${actor.agentId}:reserved`],internalAllocation:true};}
  receipt(actor,transferId) {this.role(actor,'agent','master','finance_maker','finance_checker','auditor');const t=this.owned(actor,this.s.transfers.find(t=>t.id===transferId));ensure(t.status==='COMPLETED','Final receipt unavailable for this state',409);const q=this.s.quotes.find(q=>q.id===t.quoteId);return {reference:t.reference,status:t.status,send:q.send,fee:q.fee,total:q.total,receive:q.receive,targetCurrency:q.targetCurrency,completedAt:t.completedAt,synthetic:true};}
  view(actor,resource) {
    const agent=actor.role==='agent';if(agent)this.role(actor,'agent');
    const allowed={agents:['master','finance_maker','finance_checker','auditor'],treasury:['master','finance_maker','finance_checker','auditor'],allocations:['finance_maker','finance_checker','auditor'],funding:['finance_maker','finance_checker','auditor'],customers:['agent','compliance'],documents:['compliance'],beneficiaries:['agent'],quotes:['agent','finance_maker'],payments:['finance_maker','finance_checker'],transfers:['agent','master','finance_maker','finance_checker','auditor'],topups:['agent','finance_maker','finance_checker','auditor'],policies:['agent','finance_maker','finance_checker','auditor'],audit:['auditor','master'],reconciliations:['finance_checker','auditor'],commissions:['agent','finance_maker','finance_checker','auditor'],settlements:['agent','finance_maker','finance_checker','auditor'],staff:['master']};
    ensure(allowed[resource]?.includes(actor.role),'Forbidden',403);
    if(resource==='treasury')return {currency:'AED',unallocated:this.s.balances.treasury,consumed:this.s.balances.consumed,externalProviderBalance:new MockPhotonPay(this.s.provider).getBalanceSnapshot(),fresh:this.now-this.s.provider.asOf<=300000,frozen:this.s.frozen,wallets:this.s.agents.map(a=>({agentId:a.id,name:a.name,available:this.s.balances[`${a.id}:available`],reserved:this.s.balances[`${a.id}:reserved`]}))};
    if(resource==='staff')return this.s.principals.map(p=>({id:p.id,name:p.name,role:p.role,disabled:!!p.disabled}));
    const data=this.s[resource].filter(item=>!agent||item.agentId===actor.agentId||resource==='policies');
    return data.map(item=>{const copy=structuredClone(item);for(const key of ['privateData','identity','phoneCodeHash','phoneDigest','idDigest','ciphertext','wallet','password','mfa'])delete copy[key];return copy;});
  }
}
