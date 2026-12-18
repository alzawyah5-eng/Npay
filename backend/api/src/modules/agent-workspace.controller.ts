import {readFile} from 'node:fs/promises';
import {Controller,Get,Post,Req,Query,Param,HttpException,Inject,HttpCode,Header} from '@nestjs/common';
import type {Request} from 'express';
import type {Pool} from 'pg';
import {createHmac,createHash,createDecipheriv,timingSafeEqual,randomInt} from 'node:crypto';
import {authenticatedAccount} from './accounts.controller.js';
import {onboardingKey,seal} from '../../../database/onboarding.mjs';
import {decryptMobileKycDocument,decryptMobileKycProfile} from './admin-workspace.controller.js';
import {localUnverifiedPhoneTransferAllowed} from './phone-policy.js';

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const sections=['home','customers','entries','commissions','transfers','topups'];
const bad=(message:string,status=400)=>new HttpException(message,status);
const realCustomerDataEnabled=()=>process.env.NPAY_REAL_CUSTOMER_DATA_ENABLED==='true';
// Temporary local policy: false accepts agent-recorded phones. Set true when SMS
// verification is provisioned. Database KYC evidence checks remain mandatory and
// transfer commands always require phone_verified_at, regardless of this setting.
const customerPhoneVerificationEnabled=process.env.NPAY_CUSTOMER_PHONE_VERIFICATION_REQUIRED==='true';
const phoneSmsConfigured=()=>Boolean(process.env.NPAY_TWILIO_ACCOUNT_SID&&process.env.NPAY_TWILIO_AUTH_TOKEN&&
  (alphaSender(process.env.NPAY_TWILIO_FROM??'')||/^\+[1-9]\d{7,14}$/.test(process.env.NPAY_TWILIO_FROM??'')));
function e164(value:unknown):string|null{
  if(typeof value!=='string')return null;
  const phone=value.trim().replace(/[\s()-]/g,'');
  if(/^05\d{8}$/.test(phone))return '+971'+phone.slice(1);
  if(/^5\d{8}$/.test(phone))return '+971'+phone;
  if(/^00971[1-9]\d{8}$/.test(phone))return '+'+phone.slice(2);
  if(/^971[1-9]\d{8}$/.test(phone))return '+'+phone;
  return /^\+[1-9]\d{7,14}$/.test(phone)?phone:null;
}
const alphaSender=(value:string)=>value===value.trim()&&/^(?=.*[A-Za-z])[A-Za-z0-9 ]{1,11}$/.test(value);
const hash=(bytes:string|Buffer)=>createHash('sha256').update(bytes).digest();
function page(rows:Record<string,string>[]) {
  const items=rows.slice(0,50),last=items.at(-1);
  return {items,next:rows.length>50&&last?{before:last.createdAt,id:last.id}:null};
}
const date = (value:unknown,label:string) => {
  if(typeof value!=='string'||!/^\d{4}-\d\d-\d\d$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)throw bad('Enter a valid '+label+' in YYYY-MM-DD format.');
  return value;
};
function realProfile(value:unknown){
  if(!value||typeof value!=='object'||Array.isArray(value))throw bad('Complete the customer identity details.');
  const x=value as Record<string,unknown>,allowed=['name','phone','emiratesId','nationality','residence','dateOfBirth','issueDate','expiryDate','address','occupation'];
  if(Object.keys(x).some(k=>!allowed.includes(k))||allowed.some(k=>typeof x[k]!=='string'))throw bad('Complete all customer identity and address fields.');
  const p=Object.fromEntries(allowed.map(k=>[k,(x[k] as string).trim()])) as Record<string,string>;
  const phone=e164(p.phone);
  if(!p.name||p.name.length>160||!phone||!/^784\d{12}$/.test(p.emiratesId.replace(/[ -]/g,''))||
    !/^[A-Z]{2}$/.test(p.nationality)||!/^[A-Z]{2}$/.test(p.residence)||!p.address||p.address.length>500||!p.occupation||p.occupation.length>120)throw bad('Check the customer name, international mobile number, Emirates ID, country codes and address.');
  p.phone=phone;
  p.emiratesId=p.emiratesId.replace(/[ -]/g,'');
  p.dateOfBirth=date(p.dateOfBirth,'date of birth');p.issueDate=date(p.issueDate,'ID issue date');p.expiryDate=date(p.expiryDate,'ID expiry date');
  if(p.dateOfBirth<'1900-01-01'||p.dateOfBirth>=p.issueDate||p.issueDate>=p.expiryDate||p.expiryDate<new Date().toISOString().slice(0,10))throw bad('Check the customer birth, ID issue and expiry dates.');
  return p;
}
function image(encoded:unknown){
  if(typeof encoded!=='string'||encoded.length>4194304)throw bad('Attach each Emirates ID side as a JPEG or PNG image up to 3 MB.');
  const bytes=Buffer.from(encoded,'base64');
  if(!bytes.length||bytes.length>3*1024*1024||bytes.toString('base64')!==encoded)throw bad('Invalid or oversized ID image.');
  const mime=bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))?'image/png':bytes.subarray(0,3).equals(Buffer.from('ffd8ff','hex'))?'image/jpeg':null;
  if(!mime)throw bad('Use a real JPEG or PNG image of the Emirates ID.');
  return {bytes,mime};
}
function unseal(key:Buffer,ciphertext:Buffer,context:string):Buffer{
  if(ciphertext.length<29)throw Error('Invalid encrypted phone evidence');
  const decipher=createDecipheriv('aes-256-gcm',key,ciphertext.subarray(0,12));
  decipher.setAAD(Buffer.from(context));decipher.setAuthTag(ciphertext.subarray(12,28));
  return Buffer.concat([decipher.update(ciphertext.subarray(28)),decipher.final()]);
}
@Controller('v1/mobile/workspace')
export class AgentWorkspaceController {
  constructor(@Inject('NPAY_ACCOUNT_POOL') private readonly pool:Pool) {
    localUnverifiedPhoneTransferAllowed();
  }
  @Get('customer-onboarding/config')
  async customerOnboardingConfig(@Req() req:Request){
    await authenticatedAccount(this.pool,req,'agent');
    return {enabled:realCustomerDataEnabled(),synthetic:process.env.NPAY_ENV==='staging',phoneVerificationRequired:customerPhoneVerificationEnabled,
      phoneVerificationAvailable:realCustomerDataEnabled()&&phoneSmsConfigured(),
      transferPhoneVerificationRequired:!localUnverifiedPhoneTransferAllowed()};
  }
  private async registeredCustomerPhone(accountId:string,customerId:string){
    const {rows:[target]}=await this.pool.query('SELECT t.*,d.account_id AS registration_account FROM npay_private.mobile_phone_verification_target($1,$2) t CROSS JOIN npay_private.directory_codes($1,\'mobile\',ARRAY[$2::uuid]) d',[accountId,customerId]);
    if(!target)throw bad('This customer has no current approved case available for phone verification.',409);
    let key:Buffer;
    try{key=await onboardingKey(this.pool);}catch{throw bad('Customer phone verification is temporarily unavailable. Contact Npay support.',503);}
    try{
      const context=target.registration_account+'/'+target.registration_request_id+'/';
      const profile=JSON.parse(unseal(key,target.profile_ciphertext,context+'profile').toString('utf8')) as Record<string,unknown>;
      const phone=e164(profile.phone),contactPhone=unseal(key,target.phone_ciphertext,context+'phone').toString('utf8');
      if(!phone||phone!==contactPhone)throw Error('Registered phone evidence mismatch');
      return {phone,phoneCiphertext:Buffer.from(target.phone_ciphertext)};
    }catch{throw bad('Npay could not verify the encrypted phone record. No SMS was sent.',503);}
  }
  @Get(':section') @Header('Cache-Control','no-store')
  async read(@Req() req:Request,@Param('section') section:string,@Query('before') before?:string,@Query('id') id?:string) {
    const actor=await authenticatedAccount(this.pool,req,'agent');
    if(!sections.includes(section))throw bad('Unknown workspace view.',404);
    if((before!==undefined||id!==undefined)&&(!id||!uuid.test(id)||!before||!/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d(?::?\d\d)?)$/.test(before)||!Number.isFinite(Date.parse(before))))throw bad('Invalid page reference.');
    if(section==='transfers'){
      const {status,currency,customer,since}=req.query??{};
      if(status!==undefined&&!['PAYMENT_VERIFIED','RESERVED','SUBMITTING','PROVIDER_PENDING','OUTCOME_UNKNOWN','COMPLETED','DEFINITELY_FAILED','RETURNED','REFUNDED'].includes(String(status))||
        currency!==undefined&&!['BDT','PHP','PKR','INR'].includes(String(currency))||customer!==undefined&&!uuid.test(String(customer))||
        since!==undefined&&(typeof since!=='string'||!/^\d{4}-\d\d-\d\dT00:00:00Z$/.test(since)||!Number.isFinite(Date.parse(since))))throw bad('Invalid transfer filter.');
      const {rows:[{items}]}=await this.pool.query('SELECT npay_private.mobile_transfer_history($1,$2,$3,$4,$5,$6,$7) AS items',
        [actor.id,status??null,currency??null,customer??null,since??null,before??null,id??null]);
      return page(items);
    }
    if(section==='topups'){
      const result=await this.pool.query(`SELECT r.id,to_char(r.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt",r.amount_minor::text AS "amountMinor",r.currency,
        coalesce(npay_private.mobile_topup_status(r.account_id,r.id),upper(r.status)) AS status,x.reason,d.request_id IS NOT NULL AS "hasReceipt"
        FROM npay_app.top_up_requests r LEFT JOIN npay_app.top_up_rejections x ON x.request_id=r.id LEFT JOIN npay_app.top_up_receipts d ON d.request_id=r.id
        WHERE r.account_id=$1 AND ($2::timestamptz IS NULL OR (r.created_at,r.id)<($2,$3::uuid)) ORDER BY r.created_at DESC,r.id DESC LIMIT 51`,[actor.id,before??null,id??null]);
      return page(result.rows);
    }
    const {rows:[{result}]}=await this.pool.query('SELECT npay_private.mobile_workspace($1,$2,$3,$4) AS result',[actor.id,section,before??null,id??null]);
    if(section==='customers'&&result.items?.length){
      const phoneRequired=!localUnverifiedPhoneTransferAllowed();
      for(const item of result.items)item.transferPhoneVerificationRequired=phoneRequired;
      const ids=result.items.map((r:Record<string,unknown>)=>r.caseId).filter((v:unknown):v is string=>typeof v==='string'&&uuid.test(v));
      if(ids.length){const fixtures=await this.pool.query('SELECT npay_private.mobile_fixture_cases($1,$2::uuid[]) AS id',[actor.id,ids]);
        const hidden=new Set<string>(fixtures.rows.map((r:{id:string})=>r.id));result.items=result.items.filter((r:Record<string,unknown>)=>typeof r.caseId!=='string'||!hidden.has(r.caseId));}
    }
    if(section==='customers' && result.items.length){
      const customers=result.items as {id:string,caseId?:string}[];
      const {rows}=await this.pool.query(
        "SELECT d.row_id,d.customer_code,d.account_id,p.request_id,p.profile_ciphertext FROM npay_private.directory_codes($1,'mobile',$2::uuid[]) d "+
        "JOIN unnest($2::uuid[],$3::uuid[]) r(id,case_id) ON r.id=d.row_id "+
        "LEFT JOIN npay_app.mobile_case_profiles p ON p.account_id=d.account_id AND p.case_id=r.case_id",
        [actor.id,customers.map(r=>r.id),customers.map(r=>r.caseId)]);
      const key=rows.some(r=>r.profile_ciphertext)?await onboardingKey(this.pool):null;
      const byId=new Map(rows.map(r=>[r.row_id,r]));
      result.items=customers.map(r=>{
        const entry=byId.get(r.id);
        if(!entry)throw bad('Customer unavailable.',404);
        const displayName=key&&entry.profile_ciphertext
          ?decryptMobileKycProfile(key,entry.profile_ciphertext,entry.account_id+'/'+entry.request_id+'/profile').name:undefined;
        return {...r,caseId:entry.account_id===actor.id?r.caseId:undefined,customerCode:entry.customer_code,displayName};
      });
    }
    if(section!=='home')return page(result.items);
    const {rows:[state]}=await this.pool.query(`SELECT coalesce((SELECT language FROM npay_app.mobile_preferences WHERE account_id=$1),'en') AS language,
      (SELECT count(*)::int FROM npay_app.top_up_requests r WHERE account_id=$1 AND coalesce(npay_private.mobile_topup_status(r.account_id,r.id),upper(r.status)) IN ('PENDING','REQUESTED','IN_REVIEW','APPROVED','POST_FAILED')) AS "pendingTopups"`,[actor.id]);
    return {...result,...state};
  }
  @Get('transfers/:id/timeline')
  async timeline(@Req() req:Request,@Param('id') id:string){
    const actor=await authenticatedAccount(this.pool,req,'agent');
    if(!uuid.test(id))throw bad('Invalid transfer reference.');
    const {rows:[{result}]}=await this.pool.query('SELECT npay_private.mobile_transfer_timeline($1,$2) AS result',[actor.id,id]);
    if(!result)throw bad('Transfer unavailable.',404);
    return result;
  }
  @Get('customers/:id/beneficiaries') @Header('Cache-Control','no-store')
  async beneficiaries(@Req() req:Request,@Param('id') id:string,@Query('editId') editId?:string){
    const actor=await authenticatedAccount(this.pool,req,'agent');
    if(!uuid.test(id))throw bad('Invalid customer reference.');
    const {rows:[{items}]}=await this.pool.query('SELECT npay_private.mobile_beneficiary_records($1,$2) AS items',[actor.id,id]);
    const customers=items as {id:string,customerId:string,route:string,version:number,editable:boolean,createdAt:string,walletCipher?:string,cipherAccountId?:string}[];
    if(editId!==undefined && (typeof editId!=='string'||!uuid.test(editId)))throw bad('Invalid recipient reference.');
    const records=editId===undefined?customers:customers.filter(r=>r.id===editId.toLowerCase()&&r.editable&&r.walletCipher);
    if(editId!==undefined&&records.length!==1)throw bad('Editable recipient unavailable.',404);
    const key=records.some(r=>r.walletCipher)?await onboardingKey(this.pool):null;
    return {customerId:id.toLowerCase(),items:records.map(r=>{
      if(r.customerId!==id.toLowerCase())throw bad('Recipient unavailable.',409);
      const out={id:r.id,customerId:r.customerId,route:r.route,version:r.version,editable:r.editable,createdAt:r.createdAt};
      if(!key||!r.walletCipher)return out;
      try{
        const [owner,route,wallet,prior,name,relationship,purpose]=JSON.parse(unseal(key,Buffer.from(r.walletCipher,'hex'),r.cipherAccountId+'/'+r.id+'/beneficiary/'+r.version).toString('utf8'));
        if(owner.toLowerCase()!==r.customerId||route!==r.route||prior+1!==r.version)throw Error();
        if(editId!==undefined)return {...out,walletRef:wallet,legalName:name,relationship,purpose};
        return {...out,legalName:typeof name==='string'?name:undefined,maskedWallet:'•••• '+wallet.replace(/\D/g,'').slice(-4)};
      }catch{throw bad('Cannot verify saved recipient. Contact support.',409);}
    })};
  }
  @Post('customers/:id/beneficiaries') @HttpCode(200)
  async saveBeneficiary(@Req() req:Request,@Param('id') id:string){
    const actor=await authenticatedAccount(this.pool,req,'agent'),body=req.body,ref=req.get('Idempotency-Key');
    if(!uuid.test(id)||!ref||!uuid.test(ref)||!body||Object.keys(body).some(k=>!['route','walletRef','version','legalName','relationship','purpose'].includes(k))||
      !['BDT_BKASH','PHP_GCASH'].includes(body.route)||typeof body.walletRef!=='string'||!/^\+?[0-9][0-9 -]{5,30}$/.test(body.walletRef.trim())||
      !Number.isSafeInteger(body.version)||body.version<0||body.version>100000)throw bad('Enter a valid recipient wallet number for the selected route.');
    const detailKeys=['legalName','relationship','purpose'] as const;
    const hasDetails=detailKeys.some(k=>body[k]!==undefined);
    if(hasDetails && detailKeys.some(k=>typeof body[k]!=='string'||!body[k].trim()||body[k].length>120))
      throw bad('Enter the recipient name, relationship and transfer purpose.');
    const details=hasDetails ? detailKeys.map(k=>body[k].trim()) : [];
    const key=await onboardingKey(this.pool),payload=JSON.stringify([id,body.route,body.walletRef,body.version,...details]),
      encrypted=seal(key,Buffer.from(payload),actor.id+'/'+ref+'/beneficiary/'+(body.version+1)),
      digest=createHmac('sha256',key).update('npay/beneficiary/v1\0'+payload).digest();
    const db=await this.pool.connect();
    try{
      await db.query('BEGIN');
      const pin=await db.query('INSERT INTO npay_app.mobile_kyc_key(key_id) VALUES($1) ON CONFLICT(singleton) DO UPDATE SET key_id=excluded.key_id WHERE npay_app.mobile_kyc_key.key_id=excluded.key_id RETURNING singleton',[hash(key).toString('hex')]);
      if(pin.rowCount!==1)throw bad('Customer encryption unavailable.',503);
      const {rows:[{version}]}=await db.query('SELECT npay_private.mobile_save_beneficiary($1,$2,$3,$4,$5,$6,$7) AS version',[actor.id,id,ref,body.version,body.route,encrypted,digest]);
      await db.query('COMMIT');return {id:ref,version,customerId:id.toLowerCase()};
    } catch(e){await db.query('ROLLBACK');const code=(e as {code?:string}).code;
      if(['23514','23505'].includes(code??''))throw bad('The beneficiary changed. Reload its current revision.',409);
      if(['42501','P0002'].includes(code??''))throw bad('Customer unavailable for this agent.',403);
      throw e;
    }finally{db.release();}
  }
  @Get('customers/:id/revision')
  async customerRevision(@Req() req:Request,@Param('id') id:string){
    const actor=await authenticatedAccount(this.pool,req,'agent');
    if(!uuid.test(id))throw bad('Invalid case reference.');
    let row:Record<string,any>|undefined;
    try{
      const result=await this.pool.query('SELECT * FROM npay_private.mobile_case_revision_data($1,$2)',[actor.id,id]);
      row=result.rows[0];
    }catch(e){
      const code=(e as {code?:string}).code;
      if(code==='P0002')throw bad('This case has no active correction request for this agent. Refresh the customer list or contact compliance.',409);
      if(code==='42501')throw bad('This customer correction is not available to the signed-in agent.',403);
      throw e;
    }
    if(!row)throw bad('This customer case has no active correction request.',409);
    let key:Buffer;
    try{key=await onboardingKey(this.pool);}catch{
      console.error('Npay KYC revision key check failed',JSON.stringify({route:'mobile-customer-revision',stage:'key-integrity'}));
      throw bad('Npay could not verify the customer-encryption key. No identity data was displayed.',503);
    }
    const context=actor.id+'/'+row.request_id+'/';
    try{return {
        caseId:id,
        profile:decryptMobileKycProfile(key,row.profile_ciphertext,context+'profile'),
        documents:{
          front:decryptMobileKycDocument(key,row.front_ciphertext,row.front_digest,context+'front'),
          back:decryptMobileKycDocument(key,row.back_ciphertext,row.back_digest,context+'back'),
        },
        correctionReason:row.correction_reason,
        corrections:row.corrections,
        fullRevision:row.full_revision===true,
      };
    }catch{
      console.error('Npay KYC revision evidence could not be verified',JSON.stringify({route:'mobile-customer-revision',stage:'evidence-integrity'}));
      throw bad('Npay could not verify this customer’s encrypted revision. No identity data was displayed; contact compliance.',503);
    }
  }
  @Post('customers/phone-code') @HttpCode(200)
  async sendPhoneCode(@Req() req:Request){
    const actor=await authenticatedAccount(this.pool,req,'agent'),b=req.body??{},requestId=b.requestId,customerId=b.customerId;
    const existingCustomer=customerId!==undefined;
    if(!phoneSmsConfigured())throw bad('Customer SMS verification is unavailable. Check the configured SMS sender and credentials.',503);
    if(!realCustomerDataEnabled())throw bad('Real customer onboarding is disabled for this environment.',503);
    if(!uuid.test(requestId??'')||req.get('Idempotency-Key')!==requestId||
      (existingCustomer?(!uuid.test(customerId)||Object.keys(b).some(k=>!['requestId','customerId'].includes(k))):
        (Object.keys(b).some(k=>!['requestId','phone'].includes(k))||!/^\+[1-9]\d{7,14}$/.test(e164(b.phone)??''))))
      throw bad('Enter a valid phone verification request.');
    const target=existingCustomer?await this.registeredCustomerPhone(actor.id,customerId):null;
    const phone=target?.phone??(e164(b.phone)??'');
    const sid=process.env.NPAY_TWILIO_ACCOUNT_SID,secret=process.env.NPAY_TWILIO_AUTH_TOKEN,from=process.env.NPAY_TWILIO_FROM;
    const validAlphaSender=alphaSender(from??''),validPhoneSender=/^\+[1-9]\d{7,14}$/.test(from??'');
    if(!sid||!secret)throw bad('SMS verification is not configured. Contact the Npay administrator.',503);
    if(phone.startsWith('+971')&&!validAlphaSender)throw bad('UAE SMS needs a Twilio-registered alphanumeric sender ID: up to 11 ASCII letters, digits or spaces, including at least one letter.',503);
    if(!validAlphaSender&&!validPhoneSender)throw bad('Set NPAY_TWILIO_FROM to a valid E.164 number or alphanumeric sender ID.',503);
    const key=await onboardingKey(this.pool),phoneDigest=createHmac('sha256',key).update('npay/phone/v1\0'+phone).digest(),code=String(randomInt(100000,1000000));
    const prior=await this.pool.query(`SELECT expires_at>now() AS active,sent_at>now()-interval '60 seconds' AS recent,
      greatest(0,ceil(extract(epoch FROM expires_at-now())))::int AS remaining,
      twilio_message_sid AS "messageId",twilio_status AS status,twilio_error_code AS "errorCode",customer_id,phone_digest
      FROM npay_app.customer_phone_challenges
      WHERE account_id=$1 AND request_id=$2`,[actor.id,requestId]);
    if(prior.rows[0]&&((prior.rows[0].customer_id??null)!==(customerId??null)||!timingSafeEqual(prior.rows[0].phone_digest,phoneDigest)))
      throw bad('This verification reference was already used for different phone details. Start a new verification request.',409);
    if(prior.rows[0]?.active&&prior.rows[0]?.recent)return {sent:true,status:prior.rows[0].status,messageId:prior.rows[0].messageId,expiresInSeconds:prior.rows[0].remaining};
    await this.pool.query("DELETE FROM npay_app.customer_phone_challenges WHERE sent_at<now()-interval '24 hours'");
    const limits=await this.pool.query(`SELECT count(*) FILTER(WHERE account_id=$1)::int AS account_count,count(*) FILTER(WHERE phone_digest=$2)::int AS phone_count
      FROM npay_app.customer_phone_challenges WHERE sent_at>now()-interval '1 hour'`,[actor.id,phoneDigest]);
    if(limits.rows[0].account_count>=10||limits.rows[0].phone_count>=3)throw bad('SMS verification limit reached. Try again later.',429);
    const codeDigest=createHmac('sha256',key).update(['npay/phone-code/v1',actor.id,requestId,phone,code].join('\0')).digest();
    const saved=await this.pool.query(`INSERT INTO npay_app.customer_phone_challenges(account_id,request_id,phone_digest,code_digest,sent_at,expires_at,attempts,verified_at,customer_id)
      VALUES($1,$2,$3,$4,now(),now()+interval '5 minutes',0,NULL,$5)
      ON CONFLICT(account_id,request_id) DO UPDATE SET phone_digest=excluded.phone_digest,code_digest=excluded.code_digest,sent_at=now(),expires_at=now()+interval '5 minutes',attempts=0,verified_at=NULL,customer_id=excluded.customer_id
      WHERE npay_app.customer_phone_challenges.sent_at<now()-interval '60 seconds'
        AND npay_app.customer_phone_challenges.customer_id IS NOT DISTINCT FROM excluded.customer_id RETURNING request_id`,[actor.id,requestId,phoneDigest,codeDigest,customerId??null]);
    if(!saved.rowCount)throw bad('Wait one minute before requesting another verification code.',429);
    const form=new URLSearchParams({To:phone,From:from!,Body:`Your Npay verification code is ${code}. It expires in five minutes.`});
    const response=await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,{method:'POST',headers:{Authorization:'Basic '+Buffer.from(sid+':'+secret).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},body:form,signal:AbortSignal.timeout(10000)}).catch(()=>null);
    if(!response){await this.pool.query('UPDATE npay_app.customer_phone_challenges SET expires_at=now() WHERE account_id=$1 AND request_id=$2',[actor.id,requestId]);throw bad('Could not confirm SMS delivery with Twilio. Check the backend connection and Twilio message logs.',502);}
    const result=await response.json().catch(()=>({})) as {code?:unknown;status?:unknown;sid?:unknown};
    const errorCode=typeof result.code==='number'?result.code:null;
    if(!response.ok||result.status==='failed'||result.status==='undelivered'){
      await this.pool.query('UPDATE npay_app.customer_phone_challenges SET expires_at=now() WHERE account_id=$1 AND request_id=$2',[actor.id,requestId]);
      console.error('Twilio SMS rejected: HTTP '+response.status+', error '+(errorCode??'unknown')+'.');
      throw bad('Twilio rejected the SMS request'+(errorCode===null?'':' (error '+errorCode+')')+'. Check the registered UAE sender ID and Twilio message logs.',502);
    }
    const messageId=typeof result.sid==='string'&&/^SM[0-9a-f]{32}$/i.test(result.sid)?result.sid:null;
    if(!messageId){await this.pool.query('UPDATE npay_app.customer_phone_challenges SET expires_at=now() WHERE account_id=$1 AND request_id=$2',[actor.id,requestId]);throw bad('Twilio accepted the request without a trackable message reference. Contact the Npay administrator.',502);}
    const status=typeof result.status==='string'?result.status:'accepted';
    await this.pool.query(`UPDATE npay_app.customer_phone_challenges SET twilio_message_sid=$3,twilio_status=$4,
      twilio_error_code=$5,twilio_status_checked_at=now() WHERE account_id=$1 AND request_id=$2`,[actor.id,requestId,messageId,status,errorCode]);
    return {sent:true,status,messageId,errorCode,expiresInSeconds:300};
  }
  @Post('customers/phone-code/status') @HttpCode(200)
  async phoneCodeStatus(@Req() req:Request){
    const actor=await authenticatedAccount(this.pool,req,'agent'),b=req.body??{},requestId=b.requestId;
    if(!customerPhoneVerificationEnabled)throw bad('Customer phone verification is temporarily disabled.',409);
    if(!realCustomerDataEnabled())throw bad('Real customer onboarding is disabled for this environment.',503);
    if(!uuid.test(requestId??'')||Object.keys(b).some(k=>k!=='requestId'))throw bad('Invalid SMS status request.');
    const {rows:[challenge]}=await this.pool.query(`SELECT twilio_message_sid AS "messageId",twilio_status AS status,
      twilio_error_code AS "errorCode",twilio_status_checked_at AS "checkedAt" FROM npay_app.customer_phone_challenges
      WHERE account_id=$1 AND request_id=$2`,[actor.id,requestId]);
    if(!challenge?.messageId)throw bad('No trackable SMS exists for this registration. Send a new verification code.',404);
    if(challenge.checkedAt&&Date.now()-new Date(challenge.checkedAt).getTime()<5000)
      return {messageId:challenge.messageId,status:challenge.status,errorCode:challenge.errorCode};
    const sid=process.env.NPAY_TWILIO_ACCOUNT_SID,secret=process.env.NPAY_TWILIO_AUTH_TOKEN;
    if(!sid||!secret)throw bad('SMS status checking is not configured. Contact the Npay administrator.',503);
    const response=await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages/${encodeURIComponent(challenge.messageId)}.json`,
      {headers:{Authorization:'Basic '+Buffer.from(sid+':'+secret).toString('base64')},signal:AbortSignal.timeout(10000)}).catch(()=>null);
    if(!response)throw bad('Could not reach Twilio to refresh SMS delivery status.',502);
    const result=await response.json().catch(()=>({})) as {status?:unknown;error_code?:unknown};
    if(!response.ok){const errorCode=typeof result.error_code==='number'?result.error_code:null;console.error('Twilio SMS status lookup failed: HTTP '+response.status+', error '+(errorCode??'unknown')+'.');throw bad('Twilio could not return this message status. Check the Twilio console and retry.',502);}
    const status=typeof result.status==='string'?result.status:challenge.status;
    const errorCode=typeof result.error_code==='number'?result.error_code:null;
    await this.pool.query(`UPDATE npay_app.customer_phone_challenges SET twilio_status=$3,twilio_error_code=$4,
      twilio_status_checked_at=now() WHERE account_id=$1 AND request_id=$2 AND twilio_message_sid=$5`,[actor.id,requestId,status,errorCode,challenge.messageId]);
    return {messageId:challenge.messageId,status,errorCode};
  }
  @Post('customers/phone-code/verify') @HttpCode(200)
  async verifyPhoneCode(@Req() req:Request){
    const actor=await authenticatedAccount(this.pool,req,'agent'),b=req.body??{},requestId=b.requestId,customerId=b.customerId,code=b.code;
    const existingCustomer=customerId!==undefined;
    if(!phoneSmsConfigured())throw bad('Customer SMS verification is unavailable. Check the configured SMS sender and credentials.',503);
    if(!realCustomerDataEnabled())throw bad('Real customer onboarding is disabled for this environment.',503);
    if(!uuid.test(requestId??'')||req.get('Idempotency-Key')!==requestId||
      (existingCustomer?(!uuid.test(customerId)||Object.keys(b).some(k=>!['requestId','customerId','code'].includes(k))):
        (Object.keys(b).some(k=>!['requestId','phone','code'].includes(k))||!/^\+[1-9]\d{7,14}$/.test(e164(b.phone)??'')))||
      typeof code!=='string'||!/^\d{6}$/.test(code))throw bad('Enter the six-digit code sent to the customer.');
    const target=existingCustomer?await this.registeredCustomerPhone(actor.id,customerId):null;
    const phone=target?.phone??(e164(b.phone)??'');
    const key=await onboardingKey(this.pool),phoneDigest=createHmac('sha256',key).update('npay/phone/v1\0'+phone).digest(),db=await this.pool.connect();
    try{
      await db.query('BEGIN');const {rows:[r]}=await db.query('SELECT * FROM npay_app.customer_phone_challenges WHERE account_id=$1 AND request_id=$2 FOR UPDATE',[actor.id,requestId]);
      if(!r)throw bad('No verification code was sent for this customer. Request a new code.',404);
      if((r.customer_id??null)!==(customerId??null))throw bad('This verification code was not sent for the selected customer.',409);
      if(!timingSafeEqual(r.phone_digest,phoneDigest)||r.expires_at<=new Date()||r.attempts>=5)throw bad('The code expired or is no longer valid. Request a new code.',409);
      const submitted=createHmac('sha256',key).update(['npay/phone-code/v1',actor.id,requestId,phone,code].join('\0')).digest();
      if(!timingSafeEqual(r.code_digest,submitted)){await db.query('UPDATE npay_app.customer_phone_challenges SET attempts=attempts+1 WHERE account_id=$1 AND request_id=$2',[actor.id,requestId]);await db.query('COMMIT');throw bad('The verification code is incorrect.',400);}
      await db.query('UPDATE npay_app.customer_phone_challenges SET verified_at=coalesce(verified_at,now()) WHERE account_id=$1 AND request_id=$2',[actor.id,requestId]);
      if(existingCustomer){
        const result=await db.query('SELECT npay_private.mobile_confirm_customer_phone($1,$2,$3,$4,$5) AS verified',
          [actor.id,customerId,requestId,phoneDigest,target!.phoneCiphertext]);
        if(result.rows[0]?.verified!==true)throw bad('Phone verification could not be recorded. Refresh the customer and try again.',409);
      }
      await db.query('COMMIT');return {verified:true};
    }catch(e){await db.query('ROLLBACK').catch(()=>{});throw e;}finally{db.release();}
  }
  @Post('language') @HttpCode(200)
  async language(@Req() req:Request){
    const actor=await authenticatedAccount(this.pool,req,'agent'),language=req.body?.language;
    if(!['ar','en'].includes(language))throw bad('Unsupported language.');
    await this.pool.query('INSERT INTO npay_app.mobile_preferences(account_id,language) VALUES($1,$2) ON CONFLICT(account_id) DO UPDATE SET language=excluded.language,updated_at=now()',[actor.id,language]);
    return {language};
  }
  @Post('staging-customer') @HttpCode(200)
  async stagingCustomer(@Req() req:Request){
    if(process.env.NPAY_ENV!=='staging'||realCustomerDataEnabled())throw bad('Staging fixtures unavailable.',403);
    if(!req.body||Object.keys(req.body).some(k=>k!=='revision')||
       (req.body.revision!==undefined&&!uuid.test(req.body.revision)))throw bad('Only a synthetic case reference is accepted.');
    const actor=await authenticatedAccount(this.pool,req,'agent'),id=req.get('Idempotency-Key');
    if(!id||!uuid.test(id))throw bad('A registration request reference is required.');
    const reference=id.slice(0,8).toUpperCase(), revision=req.body.revision;
    const files=new URL(import.meta.url.includes('/dist/')?'../../../../database/fixtures/':'../../../database/fixtures/',import.meta.url);
    const [front,back]=await Promise.all(['front','back'].map(side=>readFile(new URL('staging-'+side+'.png',files))));
    const body={consent:true,revision,profile:{name:'STAGING CUSTOMER '+reference,phone:'+12025550100',
      emiratesId:'7840000'+String(parseInt(reference,16)%100000000).padStart(8,'0'),nationality:'AE',residence:'AE',
      dateOfBirth:'1990-01-01',issueDate:'2025-01-01',expiryDate:'2035-01-01',address:'NPAY TEST ADDRESS',occupation:'STAGING TESTER'},
      front:front.toString('base64'),back:back.toString('base64')};
    if(revision){
      const previous=await this.customerRevision(req,revision);
      Object.assign(body.profile,previous.profile);
    }
    return this.saveCustomer(actor.id,id,body,true);
  }
  @Post('customers') @HttpCode(200)
  async register(@Req() req:Request){
    const actor=await authenticatedAccount(this.pool,req,'agent'),id=req.get('Idempotency-Key'),body=req.body;
    if(!realCustomerDataEnabled())throw bad('Real customer onboarding is disabled for this environment.',503);
    return this.saveCustomer(actor.id,id,body,false);
  }
  private async saveCustomer(accountId:string,id:string|undefined,body:Request['body'],fixture:boolean){
    if(!id||!uuid.test(id)||!body||body.consent!==true||Object.keys(body).some(k=>!['consent','profile','front','back','revision'].includes(k))||
      (body.revision!=null&&(typeof body.revision!=='string'||!uuid.test(body.revision))))throw bad('Confirm customer consent and both real ID images.');
    const profile=realProfile(body.profile),front=image(body.front),back=image(body.back);
    if(front.bytes.equals(back.bytes))throw bad('Upload a separate front and back image of the identity document.');
    const key=await onboardingKey(this.pool),mac=(domain:string,s:string|Buffer)=>createHmac('sha256',key).update(domain+'\0').update(s).digest();
    let preservedPhoneVerification=false;
    if(body.revision){
      const {rows:[previous]}=await this.pool.query('SELECT * FROM npay_private.mobile_case_revision_data($1,$2)',[accountId,body.revision]);
      if(!previous)throw bad('This correction request is no longer open. Refresh the customer record.',409);
      const context=accountId+'/'+previous.request_id+'/';
      const oldProfile=decryptMobileKycProfile(key,previous.profile_ciphertext,context+'profile');
      const oldFront=decryptMobileKycDocument(key,previous.front_ciphertext,previous.front_digest,context+'front');
      const oldBack=decryptMobileKycDocument(key,previous.back_ciphertext,previous.back_digest,context+'back');
      const requested=new Set<string>((previous.corrections as {type:string;key:string}[]).map(item=>item.type+':'+item.key));
      if(previous.full_revision!==true){
        for(const field of Object.keys(profile))if(!requested.has('PROFILE_FIELD:'+field)&&profile[field]!==oldProfile[field])
          throw bad('Only the profile fields listed in the correction request can be changed.',409);
        if(!requested.has('DOCUMENT_SIDE:front')&&!Buffer.from(oldFront.image,'base64').equals(front.bytes))
          throw bad('The front ID image was not requested for correction; its original evidence must remain unchanged.',409);
        if(!requested.has('DOCUMENT_SIDE:back')&&!Buffer.from(oldBack.image,'base64').equals(back.bytes))
          throw bad('The back ID image was not requested for correction; its original evidence must remain unchanged.',409);
      }
      preservedPhoneVerification=previous.phone_verified===true&&profile.phone===oldProfile.phone;
    }
    const phoneDigest=mac('npay/phone/v1',profile.phone);
    const db=await this.pool.connect();
    try {
      await db.query('BEGIN');
      let phoneVerified=fixture||preservedPhoneVerification;
      if(customerPhoneVerificationEnabled&&!fixture){
        const verified=await db.query('SELECT 1 FROM npay_app.customer_phone_challenges WHERE account_id=$1 AND request_id=$2 AND phone_digest=$3 AND verified_at IS NOT NULL AND expires_at>now()',[accountId,id,phoneDigest]);
        if(!verified.rowCount)throw bad('Verify this customer phone by SMS before submitting.',409);
        phoneVerified=true;
      }
      const requestDigest=mac('npay/mobile/customer-submission/v3',JSON.stringify([profile,body.revision??null,front.bytes,back.bytes,true,phoneVerified]));
      const prior=await db.query('SELECT case_id AS "caseId" FROM npay_app.mobile_case_profiles WHERE account_id=$1 AND request_id=$2 AND payload_digest=$3',[accountId,id,requestDigest]);
      const registration=async(caseId:string)=>{
        const {rows:[entry]}=await db.query("SELECT customer_code,customer_id FROM npay_private.directory_codes($1,'mobile_case',ARRAY[$2::uuid])",[accountId,caseId]);
        if(!entry)throw bad('Customer registration unavailable.',409);
        await db.query('COMMIT');
        return {caseId,customerId:entry.customer_id,customerCode:entry.customer_code};
      };
      if(prior.rowCount)return await registration(prior.rows[0].caseId);
      const fingerprint=hash(key).toString('hex');
      const pin=await db.query('INSERT INTO npay_app.mobile_kyc_key(key_id) VALUES($1) ON CONFLICT(singleton) DO UPDATE SET key_id=excluded.key_id WHERE npay_app.mobile_kyc_key.key_id=excluded.key_id RETURNING singleton',[fingerprint]);
      if(pin.rowCount!==1)throw bad('Customer encryption unavailable.',503);
      const {rows:[row]}=await db.query('SELECT npay_private.'+(fixture?'register_staging_fixture':'mobile_register_customer')+'($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) AS "caseId"',
        [accountId,id,requestDigest,mac('npay/mobile/customer-identifier/v1',profile.emiratesId),
        seal(key,Buffer.from(JSON.stringify(profile)),accountId+'/'+id+'/profile'),seal(key,Buffer.from(profile.phone),accountId+'/'+id+'/phone'),
        seal(key,front.bytes,accountId+'/'+id+'/front'),seal(key,back.bytes,accountId+'/'+id+'/back'),hash(front.bytes),hash(back.bytes),
        profile.dateOfBirth,profile.issueDate,profile.expiryDate,body.revision??null,phoneVerified]);
      await db.query('INSERT INTO npay_app.mobile_case_profiles(account_id,request_id,case_id,payload_digest,profile_ciphertext) VALUES($1,$2,$3,$4,$5) ON CONFLICT(account_id,request_id) DO NOTHING',
        [accountId,id,row.caseId,requestDigest,seal(key,Buffer.from(JSON.stringify(profile)),accountId+'/'+id+'/profile')]);
      if(!fixture)await db.query('UPDATE npay_app.customer_phone_challenges SET expires_at=now() WHERE account_id=$1 AND request_id=$2',[accountId,id]);
      return await registration(row.caseId);
    }catch(e){
      await db.query('ROLLBACK');
      const code=(e as {code?:string}).code;
      if(code==='42501'||code==='P0002')throw bad('An active agent wallet and an eligible case are required.',403);
      if(code==='23505'||code==='23514')throw bad('This registration already exists or its revision is no longer eligible.',409);
      throw e;
    }finally{db.release();}
  }
}
