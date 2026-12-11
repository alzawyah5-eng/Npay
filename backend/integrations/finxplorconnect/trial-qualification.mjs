import {createHash,createPublicKey,verify} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {localFixtures} from './preflight.mts';
import {prepareCreateRequest,scaledDecimal} from './transfers.mts';
import {readSettings,sandboxOrigin} from './settings.mts';

export const hash=value=>createHash('sha256').update(value).digest('hex');
const hex=/^[a-f0-9]{64}$/;
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const positive=v=>typeof v==='string'&&/^[1-9]\d{0,17}$/.test(v);
export const evidenceFields=['fundingRef','beneficiaryDigest','senderDigest','destinationEvidence','providerGuarantee','fixtureEvidence',
  'paymentConsentEvidence','complianceEvidence','operatorMfaEvidence','recoveryEvidence','walletSemanticsEvidence','settlementEvidence'];
const privateDir=new URL(import.meta.url.includes('/dist/integrations/')?'../../../private/':'../../private/',import.meta.url);
export class TrialError extends Error {}
export function requireTrial(ok,code){if(!ok)throw new TrialError(code);}
export function sandboxTrust(env){
  readSettings(env);
  const b64=env.FINXPLOR_TRIAL_AUTHORITY_SPKI;
  if(!b64)return null;
  const key=createPublicKey({key:Buffer.from(b64,'base64'),format:'der',type:'spki'});
  requireTrial(key.asymmetricKeyType==='ed25519','TRIAL_AUTHORITY_INVALID');
  return key;
}
async function readEnvelope(id,type){
  requireTrial(uuid.test(id),'INVALID_DRAFT');
  try{return JSON.parse(await readFile(new URL('finxplor-'+id+'-'+type+'.json',privateDir),'utf8'));}
  catch(e){if(e.code==='ENOENT')return null;throw new TrialError('TRIAL_EVIDENCE_INVALID');}
}
export function trialEvidence(env,{loadEnvelope=readEnvelope,loadFixtures=localFixtures}={}){
  const key=sandboxTrust(env);
  const account=env.FINXPLOR_SANDBOX_API_KEY?hash(env.FINXPLOR_SANDBOX_API_KEY):null;
  async function signed(id,type){
    requireTrial(key&&account,'TRIAL_AUTHORITY_REQUIRED');
    const file=await loadEnvelope(id,type);
    requireTrial(file, type==='terms'?'SIGNED_TRIAL_TERMS_REQUIRED':'ORIGINAL_REFERENCE_REQUIRED');
    requireTrial(typeof file.payload==='string'&&file.payload.length<=32768&&typeof file.signature==='string','INVALID_TRIAL_SIGNATURE');
    const bytes=Buffer.from(file.payload,'base64');
    requireTrial(verify(null,bytes,key,Buffer.from(file.signature,'base64')),'INVALID_TRIAL_SIGNATURE');
    const t=JSON.parse(bytes.toString('utf8'));
    requireTrial(t.purpose==='npay-finxplor-'+type+'-v1'&&t.origin===sandboxOrigin&&t.draftId===id&&
      t.accountDigest===account,'TRIAL_SCOPE_MISMATCH');
    return {t,digest:hash(bytes),signature:file.signature};
  }
  async function prepare(draft){
    const f=await loadFixtures();
    requireTrial(f?.environment==='sandbox'&&f.synthetic===true&&Array.isArray(f.cases)&&draft.sender_fixture&&draft.recipient_fixture,'APPROVED_FIXTURE_REQUIRED');
    const rows=f.cases.filter(r=>r.senderRef===draft.sender_fixture&&r.recipientRef===draft.recipient_fixture&&
      r.optionId===draft.option_id&&r.currency===draft.receive_currency&&r.deliveryMethod===draft.delivery_method);
    requireTrial(rows.length===1,'MATCHING_FIXTURE_REQUIRED');
    const row=rows[0], country={BDT:['BD','BGD'],PKR:['PK','PAK'],INR:['IN','IND']}[row.currency];
    requireTrial(country&&row.beneficiary?.countryCodeIso2===country[0]&&row.beneficiary.countryCodeIso3===country[1]&&
      row.beneficiary.bankName===draft.institution,'FIXTURE_ROUTE_MISMATCH');
    const input={source:{currency:'USD',amountMinor:String(draft.source_minor)},destination:row.currency,
      deliveryMethod:row.deliveryMethod,sender:row.sender,beneficiary:row.beneficiary,remittancePurpose:row.remittancePurpose,idempotencyKey:draft.id};
    const wire=prepareCreateRequest(input);
    return {input,wire,bodyDigest:hash(wire.body)};
  }
  return {account,async terms(draft){
    const {t,digest,signature}=await signed(draft.id,'terms');
    const prepared=await prepare(draft);
    requireTrial(t.bodyDigest===prepared.bodyDigest&&t.agentId===draft.agent_id&&uuid.test(t.checkerId)&&t.agentId!==t.checkerId&&
      t.optionId===draft.option_id&&t.currency===draft.receive_currency&&t.sourceMinor===String(draft.source_minor),'TRIAL_BINDING_MISMATCH');
    requireTrial(positive(t.sourceMinor)&&positive(t.receiveMinor)&&positive(t.maxDebitMinor)&&positive(t.debitMinor)&&
      typeof t.feeMinor==='string'&&/^(0|[1-9]\d{0,17})$/.test(t.feeMinor)&&BigInt(t.sourceMinor)+BigInt(t.feeMinor)===BigInt(t.debitMinor)&&
      BigInt(t.debitMinor)<=BigInt(t.maxDebitMinor)&&typeof t.rate==='string'&&/^\d{1,19}(?:\.\d{1,18})?$/.test(t.rate)&&
      (BigInt(t.sourceMinor)*scaledDecimal(t.rate,18)+5n*10n**17n)/10n**18n===BigInt(t.receiveMinor),'FIRM_PRICING_REQUIRED');
    if(draft.agent_rate_id)requireTrial(draft.agent_rate&&scaledDecimal(t.rate,18)===scaledDecimal(draft.agent_rate,18),'PUBLISHED_RATE_TERMS_MISMATCH');
    requireTrial(typeof t.expiresAt==='string'&&Date.parse(t.expiresAt)>Date.now()&&new Date(t.expiresAt).toISOString()===t.expiresAt,'TRIAL_TERMS_EXPIRED');
    for(const field of evidenceFields)
      requireTrial(typeof t[field]==='string'&&hex.test(t[field]),'QUALIFICATION_EVIDENCE_REQUIRED');
    return {...prepared,t,digest,signature};
  },async recovery(order){
    const {t}=await signed(order.draft_id,'recovery');
    requireTrial(t.termsDigest===order.terms_digest&&t.bodyDigest===order.body_digest&&hex.test(t.providerEvidence)&&
      typeof t.providerRef==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._~-]{0,127}$/.test(t.providerRef)&&
      !['quote','payout-routes'].includes(t.providerRef)&&(!order.provider_ref||order.provider_ref===t.providerRef),'RECOVERY_BINDING_MISMATCH');
    return t;
  },prepare};
}
