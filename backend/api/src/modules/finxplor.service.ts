import {localUnverifiedPhoneTransferAllowed} from './phone-policy.js';
import {createDecipheriv,createHash,createHmac} from 'node:crypto';
import {onboardingKey,seal} from '../../../database/onboarding.mjs';
import {HttpException, Inject, Injectable, Optional} from '@nestjs/common';
import {createTrialWorkflow} from '../../../integrations/finxplorconnect/trial.mjs';
import type {Pool,PoolClient} from 'pg';
import {FinxplorError, FinxplorReads} from '../../../integrations/finxplorconnect/client.mjs';
import {submissionReadiness} from '../../../integrations/finxplorconnect/preflight.mjs';
import {configuredReads,overview} from '../../../integrations/finxplorconnect/monitor.mjs';
import {readSettings} from '../../../integrations/finxplorconnect/settings.mjs';
import {currentAgentPrice,lockRate,publishRate,rateDirectory,simulatedAedServiceFeeMinor} from './agent-exchange-rates.js';

const error = (message:string, status:number) => new HttpException(message,status);
const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const fixture = /^TEST-[A-Z0-9][A-Z0-9_-]{0,39}$/;
// Legacy sandbox fixtures have no customer. Customer-linked records require the
// same administrator-to-agent ledger scope used for wallet drafts.
const adminDraftScope = `CASE WHEN d.customer_id IS NULL THEN true ELSE EXISTS (
  SELECT FROM npay_private.dashboard_wallet_draft_agents($1::uuid) scope WHERE scope.account_id=d.agent_id
) END`;
const selectDraft = `SELECT d.id, d.customer_id, d.request_key, d.option_id, d.institution, d.branch, d.delivery_method, d.source_currency,d.service_fee_minor::text, d.source_minor::text,
    d.receive_currency, d.receive_minor::text, d.exchange_rate::text, d.sender_fixture, d.recipient_fixture,
    d.observed_at, d.quote_observation_id, r.decision, r.reviewed_at, d.agent_rate_id,d.instruction_digest,
    p.source AS price_source,p.revision,trim_scale(p.rate)::text AS agent_rate,p.expires_at,
    round(d.source_minor*p.rate)::text AS agent_receive,
    s.expires_at AS simulation_expiry,s.consent_at,s.evidence_at,s.confirmed_at
  FROM npay_app.finxplor_sandbox_drafts d LEFT JOIN npay_app.finxplor_sandbox_reviews r ON r.draft_id=d.id
  LEFT JOIN npay_app.agent_exchange_rates p ON p.id=d.agent_rate_id
  LEFT JOIN npay_app.delivery_simulations s ON s.draft_id=d.id`;
type Row = {id:string; instruction_digest:Buffer|null; customer_id:string|null; request_key:string; option_id:string; institution:string; branch:string; delivery_method:string;
  source_currency:'USD'|'AED';service_fee_minor:string;source_minor:string; receive_currency:string; receive_minor:string; exchange_rate:string; sender_fixture:string|null;
  recipient_fixture:string|null; quote_observation_id:string|null; observed_at:Date; decision:'REVIEWED'|'DECLINED'|null; reviewed_at:Date|null;
  agent_rate_id:string|null;price_source:string;revision:number;agent_rate:string;expires_at:Date;agent_receive:string;
  simulation_expiry:Date|null; consent_at:Date|null; evidence_at:Date|null; confirmed_at:Date|null};
function simulationCharges(currency:'USD'|'AED',principal:string,feeMinor:string){
  return {fee:{currency,amountMinor:feeMinor},total:{currency,amountMinor:String(BigInt(principal)+BigInt(feeMinor))}};
}
function present(r:Row) {
  const age=Date.now()-r.observed_at.getTime();
  const charges=r.simulation_expiry?simulationCharges(r.source_currency,r.source_minor,r.service_fee_minor):null;
  return {id:r.id, customerId:r.customer_id, environment:'sandbox', status:r.decision==='DECLINED'?'DECLINED':'AWAITING_FIRM_QUOTE',
    simulation:r.simulation_expiry?{stage:r.confirmed_at?'SIMULATION_COMPLETE':r.evidence_at?'PAYMENT_SIMULATED':r.consent_at?'CONSENT_SIMULATED':'QUOTED',
      expiresAt:r.simulation_expiry,consentAt:r.consent_at,evidenceAt:r.evidence_at,confirmedAt:r.confirmed_at,
      ...charges}:null,
    recipientRecorded:!!r.instruction_digest,quoteOrigin:'Npay',npayQuoteId:r.quote_observation_id??r.id,providerQuoteId:null,customerPrice:null,
    agentPrice:r.agent_rate_id?{id:r.agent_rate_id,source:r.price_source,revision:r.revision,rate:r.agent_rate,
      expiresAt:r.expires_at,receive:{currency:r.receive_currency,amountMinor:r.agent_receive}}:null,
    observationFresh:age>=0&&age<readSettingsForFreshness()*1000,
    review:r.decision, reviewedAt:r.reviewed_at, optionId:r.option_id,institution:r.institution,branch:r.branch,
    deliveryMethod:r.delivery_method, source:{currency:r.source_currency,amountMinor:r.source_minor},
    receive:{currency:r.receive_currency,amountMinor:r.receive_minor}, exchangeRate:r.exchange_rate,
    fee:r.source_currency==='AED'?charges?.fee:null,totalDebit:r.source_currency==='AED'?charges?.total:null,pricing:'indicative',observedAt:r.observed_at,
    senderFixture:r.sender_fixture,recipientFixture:r.recipient_fixture};
}
function readSettingsForFreshness(){
  if(process.env.NPAY_ENV==='staging')return 300;
  try{return readSettings(process.env).freshness;}catch{return 0;}
}
const record = (v:unknown):v is Record<string,unknown> => !!v && typeof v==='object' && !Array.isArray(v);
function readInstruction(key:Buffer,row:{agent_id:string;request_key:string;recipient_instruction:Buffer}){
  const bytes=row.recipient_instruction;
  const cipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
  cipher.setAAD(Buffer.from(row.agent_id+'/'+row.request_key+'/delivery'));
  cipher.setAuthTag(bytes.subarray(12,28));
  const [legalName,reference,purpose]:string[]=JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]).toString());
  return {legalName,reference,purpose};
}
function validateRecipientReference(option:{deliveryMethod:string;label:string},reference:string){
  const format=option.deliveryMethod==='UPI'?/^[a-z0-9._+-]+@[a-z0-9.-]+$/i:
        option.deliveryMethod==='COTC'||/jazz\s*cash|easy\s*paisa/i.test(option.label)?/^\+?\d(?:[ ()-]*\d){5,19}$/:
        /^[a-z0-9][a-z0-9 -]{3,49}$/i;
  if(!format.test(reference))throw error('Check the recipient reference for this delivery method.',400);
}
function draftInput(input:unknown,key:unknown) {
  if (typeof key!=='string'||!uuid.test(key)||!record(input)||
      Object.keys(input).some(k=>!['currency','optionId','amountMinor','senderFixture','recipientFixture','customerId','agentRateId','sourceCurrency'].includes(k)))
    throw error('Invalid sandbox transfer request.',400);
  const {currency,optionId,amountMinor,senderFixture=null,recipientFixture=null}=input;
  if ((currency!=='BDT'&&currency!=='PKR'&&currency!=='INR')||typeof optionId!=='string'||!/^[a-f0-9]{64}$/.test(optionId)||
      typeof amountMinor!=='string'||!/^[1-9]\d{0,11}$/.test(amountMinor)) throw error('Choose a transfer option and a positive send amount.',400);
  if ((senderFixture===null)!==(recipientFixture===null)||
      (senderFixture!==null&&(typeof senderFixture!=='string'||!fixture.test(senderFixture)))||
      (recipientFixture!==null&&(typeof recipientFixture!=='string'||!fixture.test(recipientFixture))))
    throw error('Supply both TEST- fixture references or leave both blank.',400);
  const customerId=input.customerId??null;
  if(customerId!==null && (typeof customerId!=='string'||!uuid.test(customerId)||senderFixture!==null))
    throw error('Select an assigned customer.',400);
  const agentRateId=input.agentRateId;
  if(agentRateId!==undefined&&agentRateId!==null&&(typeof agentRateId!=='string'||!uuid.test(agentRateId)))
    throw error('Invalid published rate reference.',400);
  return {customerId,key,currency,optionId,amountMinor,senderFixture,recipientFixture,agentRateId} as const;
}

type ReadClient = Pick<FinxplorReads,'merchantCatalogue'|'quote'>;
export function sandboxReadClient(pool:Pool):ReadClient|null {
  if(process.env.NPAY_ENV==='staging'){
    const rates={BDT:120,INR:84,PKR:275,PHP:56};
    const options=(['BDT','INR','PKR'] as const).map(currency=>({
      currency,deliveryMethod:currency==='BDT'?'COTC':'BankAccount',label:'Npay mock '+currency,branch:'Staging',
      optionId:createHash('sha256').update('npay/staging/mock/'+currency).digest('hex'),
    }));
    for(const [currency,deliveryMethod,label] of [
      ['INR','UPI','UPI Transactions India'],['INR','BankAccount','State Bank of India'],
      ['BDT','COTC','Janata Bank'],['PKR','BankAccount','JazzCash'],['PKR','BankAccount','EasyPaisa'],
    ] as const){
      options.push({currency,deliveryMethod,label,branch:'Staging',
        optionId:createHash('sha256').update('npay/staging/mock/'+currency+'/'+label).digest('hex')});
    }
    return {
      async merchantCatalogue(){return {options,estimateOptions:[]};},
      async quote(source,destination){return {kind:'indicative',source,destination,
        methods:[...new Set(options.filter(o=>o.currency===destination).map(o=>o.deliveryMethod))].map(deliveryMethod=>({deliveryMethod,
          exchangeRate:String(rates[destination]),receive:{currency:destination,amountMinor:String(BigInt(source.amountMinor)*BigInt(rates[destination]))}}))};},
    };
  }
  try{return configuredReads(process.env,pool);}catch{return null;}
}

@Injectable()
export class FinxplorService {
  constructor(@Inject('NPAY_ACCOUNT_POOL') private readonly pool:Pool,
    @Inject('FINXPLOR_SANDBOX_READS') private readonly client:ReadClient|null,
    @Optional() @Inject('FINXPLOR_TRIAL') private readonly trial?:ReturnType<typeof createTrialWorkflow>) {}
  private catalogue?:{at:number; pending:ReturnType<ReadClient['merchantCatalogue']>};
  pricing(actor:string,admin=false,baseCurrency='USD'){return this.asOperator(actor,db=>rateDirectory(db,admin,readSettingsForFreshness(),baseCurrency));}
  publish(actor:string,body:unknown){return this.asOperator(actor,db=>publishRate(db,actor,body,readSettingsForFreshness()));}
  async monitoring(actor:string){return {...await overview(this.pool),executionEnabled:this.trial?.enabled===true,
    openTrials:this.trial?await this.trial.openTrials(actor):[]};}

  private async asOperator<T>(actor:string,operation:(db:PoolClient)=>Promise<T>) {
    const db=await this.pool.connect();
    try {
      await db.query('BEGIN');
      await db.query("SELECT set_config('npay.finxplor_actor',$1,true)",[actor]);
      const result=await operation(db);
      await db.query('COMMIT');
      return result;
    } catch(e) {await db.query('ROLLBACK'); throw e;} finally {db.release();}
  }

  private async read<T>(operation:(client:ReadClient)=>Promise<T>) {
    if (!this.client) throw error('Finxplor sandbox credentials are unavailable.',503);
    try {return await operation(this.client);}
    catch (e) {
      if (e instanceof FinxplorError && e.status===429) throw error('Sandbox rate limit reached. Try again in a minute.',429);
      throw error('The Finxplor sandbox could not verify this request.',502);
    }
  }
  async routes(refresh=false) {
    if (refresh || !this.catalogue || Date.now()-this.catalogue.at>=30_000) {
      const pending=this.read(c=>c.merchantCatalogue());
      this.catalogue={at:Date.now(),pending};
      pending.catch(()=>{if(this.catalogue?.pending===pending)this.catalogue=undefined;});
    }
    return this.catalogue.pending;
  }
  async estimate(actor:string,body:unknown) {
    if(!record(body)||Object.keys(body).some(k=>!['optionId','currency','amountMinor','agentRateId','sourceCurrency'].includes(k)))
      throw error('Invalid sandbox estimate request.',400);
    const {optionId,currency,amountMinor,sourceCurrency='USD'}=body;
    if(sourceCurrency!=='USD'&&sourceCurrency!=='AED')throw error('Unsupported send currency.',400);
    if(typeof amountMinor!=='string'||!/^[1-9]\d{0,11}$/.test(amountMinor)||
      typeof optionId!=='string'||!/^[a-f0-9]{64}$/.test(optionId)||
      (currency!=='BDT'&&currency!=='PKR'&&currency!=='INR'))
      throw error('Choose a listed option and a positive send amount.',400);
    const catalogue=await this.routes();
    const option=[...catalogue.options,...catalogue.estimateOptions].find(o=>o.optionId===optionId&&o.currency===currency);
    if(!option)throw error('This option is no longer listed. Refresh the routes.',409);
    if(sourceCurrency==='AED'){
      const agentPrice=await this.asOperator(actor,db=>currentAgentPrice(db,currency,amountMinor,body.agentRateId,'AED'));
      const charges=simulationCharges('AED',amountMinor,String(simulatedAedServiceFeeMinor));
      return {environment:'sandbox',pricing:'indicative',source:{currency:sourceCurrency,amountMinor},optionId,agentPrice,
        receive:agentPrice!.receive,exchangeRate:agentPrice!.rate,fee:charges.fee,totalDebit:charges.total};
    }
    const quote=await this.read(c=>c.quote({currency:'USD',amountMinor},option.currency));
    const method=quote.methods.find(m=>m.deliveryMethod===option.deliveryMethod);
    if(!method)throw error('Finxplor did not return an estimate for this method.',409);
    const agentPrice=await this.asOperator(actor,db=>currentAgentPrice(db,currency,amountMinor,body.agentRateId));
    return {environment:'sandbox',pricing:'indicative',source:{currency:'USD',amountMinor},optionId,agentPrice,
      receive:method.receive,exchangeRate:method.exchangeRate,fee:null,totalDebit:null};
  }
  async create(agent:string,key:unknown,body:unknown,instruction?:unknown,simulate=false) {
    if(simulate && !['local','staging'].includes(process.env.NPAY_ENV??''))throw error('Simulation unavailable.',403);
    const input=draftInput(body,key);
    const base=simulate?'AED':'USD';
    if(!record(body)||(body.sourceCurrency??'USD')!==base)throw error('Refresh the app and request a new '+base+' quote.',400);
    if(simulate && !input.agentRateId)throw error('Review the current published AED rate before continuing.',409);
    let encrypted:Buffer|null=null,digest:Buffer|null=null,keyId:string|null=null;
    let expectedReceive:string|undefined, method:string|undefined,recipientReference:string|undefined;
    if(instruction!==undefined){
      if(!input.customerId||!record(instruction))throw error('Select a customer and recipient.',400);
      let {legalName,reference}=instruction;
      const {purpose,deliveryMethod,receiveMinor,savedRecipient}=instruction;
      const secret=await onboardingKey(this.pool);
      if(savedRecipient!==undefined){
        if(typeof savedRecipient!=='string'||!uuid.test(savedRecipient)||legalName!==undefined||reference!==undefined)
          throw error('Invalid saved recipient.',400);
        const row=await this.asOperator(agent,async db=>(await db.query(
          'SELECT agent_id,request_key,recipient_instruction FROM npay_app.available_delivery_recipients WHERE customer_id=$1 AND option_id=$2 AND id=$3',
          [input.customerId,input.optionId,savedRecipient])).rows[0]);
        if(!row)throw error('Recipient unavailable for this customer and route.',404);
        ({legalName,reference}=readInstruction(secret,row));
      }
      const validText=(s:unknown,max:number):s is string=>typeof s==='string'&&s.trim().length>0&&s.length<=max;
      if(!validText(legalName,120)||!validText(reference,100)||!validText(purpose,120)||!validText(deliveryMethod,40)||
        typeof receiveMinor!=='string'||!/^\d{1,30}$/.test(receiveMinor))throw error('Enter the recipient details and review the estimate.',400);
      keyId=createHash('sha256').update(secret).digest('hex');
      const payload=JSON.stringify([legalName.trim(),reference.trim(),purpose.trim(),deliveryMethod,receiveMinor]);
      encrypted=seal(secret,Buffer.from(payload),agent+'/'+input.key+'/delivery');
      digest=createHmac('sha256',secret).update('npay/delivery/v1/'+payload).digest();
      expectedReceive=receiveMinor;
      method=deliveryMethod;
      recipientReference=reference.trim();
    }
    const replay=async(db:PoolClient)=>{
      const {rows:[row]}=await db.query<Row>(selectDraft+' WHERE d.agent_id=$1 AND d.request_key=$2',[agent,input.key]);
      if(!row)return;
      if(row.source_currency!==base||Boolean(row.simulation_expiry)!==simulate||(row.instruction_digest?.toString('hex')??null)!==(digest?.toString('hex')??null)||row.customer_id!==input.customerId||row.option_id!==input.optionId||row.source_minor!==input.amountMinor||row.receive_currency!==input.currency||
         row.sender_fixture!==input.senderFixture||row.recipient_fixture!==input.recipientFixture||
         (input.agentRateId!==undefined&&row.agent_rate_id!==input.agentRateId))
        throw error('This request key already belongs to a different draft.',409);
      return present(row);
    };
    const previous=await this.asOperator(agent,replay);
    if(previous)return previous;
    const unavailable=()=>error('This sandbox delivery option is unavailable. Refresh the routes.',409);
    if(!digest && this.catalogue && Date.now()-this.catalogue.at<30_000 &&
       !(await this.catalogue.pending).options.some(o=>o.optionId===input.optionId&&o.currency===input.currency))throw unavailable();
    const catalogue=await this.routes(true);
    const choices=digest?[...catalogue.options,...catalogue.estimateOptions]:catalogue.options;
    const options=choices.filter(o=>o.optionId===input.optionId&&o.currency===input.currency);
    if(options.length!==1)throw unavailable();
    const option=options[0];
    if(method && option.deliveryMethod!==method)throw unavailable();
    if(recipientReference)validateRecipientReference(option,recipientReference);
    const quote=simulate?null:await this.read(c=>c.quote({currency:'USD',amountMinor:input.amountMinor},input.currency));
    const prices=quote?.methods.filter(m=>m.deliveryMethod===option.deliveryMethod);
    if(quote && prices?.length!==1)throw error('The sandbox could not price the selected delivery method.',409);
    return this.asOperator(agent,async db=>{
      if(input.customerId) {
        await db.query("SELECT set_config('npay.nonprod_phone_transfer_bypass',$1,true)",[String(localUnverifiedPhoneTransferAllowed())]);
        const {rows:[customer]}=await db.query("SELECT npay_private.mobile_transfer_customer_ready($1,$2) AS ready",[agent,input.customerId]);
        if(!customer.ready) throw error('Refresh the assigned customer and wallet eligibility before saving.',409);
      }
      await lockRate(db,input.currency,true,base);
      const agentPrice=await currentAgentPrice(db,input.currency,input.amountMinor,input.agentRateId,base);
      const price=simulate?{receive:agentPrice!.receive,exchangeRate:agentPrice!.rate}:prices![0];
      if(digest){
        if((agentPrice?.receive.amountMinor??price.receive.amountMinor)!==expectedReceive)throw error('The estimate changed. Review a new estimate.',409);
        if(simulate && BigInt(expectedReceive!)<=0n)throw error('Increase the amount to produce a positive receiving amount.',409);
        const pin=await db.query('INSERT INTO npay_app.mobile_kyc_key(key_id) VALUES($1) ON CONFLICT(singleton) DO UPDATE SET key_id=excluded.key_id WHERE npay_app.mobile_kyc_key.key_id=excluded.key_id RETURNING singleton',[keyId]);
        if(pin.rowCount!==1)throw error('Recipient encryption unavailable.',503);
      }
      const created=await db.query(`INSERT INTO npay_app.finxplor_sandbox_drafts
        (agent_id,request_key,option_id,institution,branch,delivery_method,source_currency,source_minor,receive_currency,
         receive_minor,exchange_rate,sender_fixture,recipient_fixture,quote_observation_id,observed_at,agent_rate_id,customer_id,recipient_instruction,instruction_digest,service_fee_minor)
        VALUES ($1,$2,$3,$4,$5,$6,$19,$7,$8,$9,trim_scale($10::numeric),$11,$12,$13,coalesce($14::timestamptz,clock_timestamp()),$15,$16,$17,$18,$20)
        ON CONFLICT(agent_id,request_key) DO NOTHING RETURNING id`,
        [agent,input.key,option.optionId,option.label,option.branch,option.deliveryMethod,input.amountMinor,input.currency,
         price.receive.amountMinor,price.exchangeRate,input.senderFixture,input.recipientFixture,
         quote && 'npayQuoteId' in quote?quote.npayQuoteId:null,quote && 'observedAt' in quote?quote.observedAt:null,agentPrice?.id??null,input.customerId,encrypted,digest,base,simulate?simulatedAedServiceFeeMinor:0]);
      if(simulate && created.rowCount){
        const end=await db.query(`INSERT INTO npay_app.delivery_simulations(draft_id,agent_id,expires_at)
          SELECT $1,$2,expiry FROM (SELECT least(clock_timestamp()+interval '5 minutes',$3::timestamptz) expiry) q
          WHERE expiry>clock_timestamp()`,[created.rows[0].id,agent,agentPrice?.expiresAt??null]);
        if(!end.rowCount)throw error('Rate expired. Request a new quote.',409);
      }
      return (await replay(db))!;
    });
  }
  async simulationStep(id:string,agent:string,body:unknown){
    if(!['local','staging'].includes(process.env.NPAY_ENV??''))throw error('Simulation unavailable.',403);
    if(!uuid.test(id)||!record(body)||Object.keys(body).length!==1)throw error('Invalid simulation step.',400);
    const fields={CONSENT_SIMULATED:'consent_at',PAYMENT_SIMULATED:'evidence_at',SIMULATION_COMPLETE:'confirmed_at'} as const;
    const stage=body.stage;
    if(stage!=='CONSENT_SIMULATED'&&stage!=='PAYMENT_SIMULATED'&&stage!=='SIMULATION_COMPLETE')throw error('Unknown simulation step.',400);
    return this.asOperator(agent,async db=>{
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[id]);
      const read=async()=>(await db.query<Row>(selectDraft+' WHERE d.id=$1 AND d.agent_id=$2',[id,agent])).rows[0];
      const row=await read();
      if(!row?.simulation_expiry||!row.customer_id||!row.instruction_digest)throw error('Simulation unavailable.',404);
      const field=fields[stage];
      if(row[field])return present(row);
      if(row.decision==='DECLINED')throw error('This request was declined.',409);
      if((stage==='PAYMENT_SIMULATED'&&!row.consent_at)||(stage==='SIMULATION_COMPLETE'&&!row.evidence_at))
        throw error('Complete the previous simulation step first.',409);
      await db.query("SELECT set_config('npay.nonprod_phone_transfer_bypass',$1,true)",[String(localUnverifiedPhoneTransferAllowed())]);
      const {rows:[customer]}=await db.query('SELECT npay_private.mobile_transfer_customer_ready($1,$2) AS ready',[agent,row.customer_id]);
      if(!customer.ready)throw error('Customer or wallet eligibility changed.',409);
      const result=await db.query(`UPDATE npay_app.delivery_simulations SET ${field}=statement_timestamp()
        WHERE draft_id=$1 AND agent_id=$2 AND expires_at>statement_timestamp()`,[id,agent]);
      if(!result.rowCount)throw error('Simulation quote expired. Request a new quote.',409);
      return present(await read());
    });
  }
  async list(actor:string,currency?:string,all=false,customerId?:string) {
    if(currency!==undefined&&!['BDT','PKR','INR'].includes(currency))throw error('Unknown transfer destination.',400);
    if(customerId!==undefined && (typeof customerId!=='string'||!uuid.test(customerId)))throw error('Invalid customer reference.',400);
    const scope=all ? adminDraftScope : 'd.agent_id=$1';
    const {rows}=await this.asOperator(actor,db=>db.query<Row>(selectDraft+
      ` WHERE ${scope} AND ($2::text IS NULL OR d.receive_currency=$2) AND ($3::uuid IS NULL OR d.customer_id=$3) ORDER BY d.observed_at DESC,d.id DESC LIMIT 50`,
      [actor,currency??null,customerId??null]));
    return rows.map(present);
  }
  async find(id:string,agent:string) {
    if(!uuid.test(id))throw error('Transfer draft not found.',404);
    const {rows:[row]}=await this.asOperator(agent,db=>db.query<Row>(selectDraft+' WHERE d.id=$1 AND d.agent_id=$2',[id,agent]));
    if(!row)throw error('Transfer draft not found.',404);
    return present(row);
  }
  async simulationDetails(id:string,agent:string){
    const draft=await this.find(id,agent);
    if(!draft.simulation)throw error('Simulation unavailable.',404);
    const row=await this.asOperator(agent,async db=>(await db.query(
      'SELECT agent_id,request_key,recipient_instruction FROM npay_app.finxplor_sandbox_drafts WHERE id=$1 AND agent_id=$2',
      [id,agent])).rows[0]);
    const {legalName,reference,purpose}=readInstruction(await onboardingKey(this.pool),row);
    return {...draft,beneficiary:{legalName,maskedReference:'•••• '+reference.slice(-4),purpose}};
  }
  async saveRecipient(agent:string,customer:string,requestKey:unknown,body:unknown){
    if(!uuid.test(customer)||typeof requestKey!=='string'||!uuid.test(requestKey)||!record(body)||
      typeof body.optionId!=='string'||!/^[a-f0-9]{64}$/.test(body.optionId)||
      typeof body.legalName!=='string'||!body.legalName.trim()||body.legalName.length>120||
      typeof body.reference!=='string'||!body.reference.trim()||body.reference.length>100)throw error('Enter the beneficiary details.',400);
    const replacesId=body.replacesId??null;
    if(replacesId!==null&&(typeof replacesId!=='string'||!uuid.test(replacesId)))throw error('Invalid recipient reference.',400);
    const {optionId}=body, legalName=body.legalName.trim(), reference=body.reference.trim();
    const catalog=await this.routes();
    const option=[...catalog.options,...catalog.estimateOptions].find(o=>o.optionId===optionId);
    if(!option)throw error('Refresh the available delivery options.',409);
    validateRecipientReference(option,reference);
    return this.asOperator(agent,async db=>{
      const visible=await db.query('SELECT npay_app.delivery_recipient_visible($1) AS allowed',[customer]);
      if(!visible.rows[0].allowed)throw error('Customer unavailable.',404);
      const key=await onboardingKey(db);
      const pin=await db.query('INSERT INTO npay_app.mobile_kyc_key(key_id) VALUES($1) ON CONFLICT(singleton) DO UPDATE SET key_id=excluded.key_id WHERE npay_app.mobile_kyc_key.key_id=excluded.key_id RETURNING singleton',[createHash('sha256').update(key).digest('hex')]);
      if(!pin.rowCount)throw error('Customer encryption unavailable.',503);
      const prior=await db.query('SELECT * FROM npay_app.saved_delivery_recipients WHERE agent_id=$1 AND request_key=$2',[agent,requestKey]);
      let row=prior.rows[0];
      if(!row){
        if(replacesId){
          const selected=await db.query('SELECT id FROM npay_app.available_delivery_recipients WHERE id=$1 AND customer_id=$2 AND option_id=$3',[replacesId,customer,optionId]);
          if(!selected.rowCount)throw error('Beneficiary changed. Refresh and try again.',409);
        }
        const inserted=await db.query(`INSERT INTO npay_app.saved_delivery_recipients(agent_id,customer_id,option_id,request_key,recipient_instruction,replaces_id)
          VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING *`,
          [agent,customer,optionId,requestKey,seal(key,Buffer.from(JSON.stringify([legalName,reference])),agent+'/'+requestKey+'/delivery'),replacesId]);
        row=inserted.rows[0]??(await db.query('SELECT * FROM npay_app.saved_delivery_recipients WHERE agent_id=$1 AND request_key=$2',[agent,requestKey])).rows[0];
      }
      if(!row||row.customer_id!==customer||row.option_id!==optionId||row.replaces_id!==replacesId)throw error('Beneficiary changed. Refresh and try again.',409);
      const original=readInstruction(key,row);
      if(original.legalName!==legalName||original.reference!==reference)throw error('This save request has changed.',409);
      return {id:row.id,customerId:row.customer_id,optionId,legalName,maskedReference:'•••• '+reference.slice(-4)};
    });
  }
  async savedRecipients(agent:string,customer:string,option?:string,editId?:string){
    if(editId!==undefined&&!uuid.test(editId))throw error('Invalid recipient reference.',400);
    if(!uuid.test(customer)||(option!==undefined&&!/^[a-f0-9]{64}$/.test(option)))throw error('Choose a customer and delivery option.',400);
    return this.asOperator(agent,async db=>{
      const {rows:[scope]}=await db.query('SELECT npay_app.delivery_recipient_visible($1) AS allowed',[customer]);
      if(!scope.allowed)throw error('Customer unavailable.',404);
      const {rows}=await db.query('SELECT id,agent_id,customer_id,option_id,request_key,recipient_instruction FROM npay_app.available_delivery_recipients WHERE customer_id=$1 AND ($2::text IS NULL OR option_id=$2) AND ($3::uuid IS NULL OR id=$3) ORDER BY observed_at DESC,id DESC LIMIT 100',[customer,option??null,editId??null]);
      if(!rows.length){
        if(editId)throw error('This saved beneficiary has changed. Reopen the beneficiary list.',404);
        return [];
      }
      const key=await onboardingKey(db), seen=new Set<string>();
      return rows.flatMap(row=>{
        const {legalName,reference}=readInstruction(key,row);
        const identity=JSON.stringify([row.option_id,legalName,reference]);
        if(seen.has(identity))return [];
        seen.add(identity);
        return [{id:row.id,customerId:row.customer_id,optionId:row.option_id,legalName,...(editId?{reference}:{}),maskedReference:'•••• '+reference.slice(-4)}];
      });
    });
  }
  async recipientForEdit(agent:string,customer:string,id:string,option?:string){
    if(!option)throw error('Choose a delivery option.',400);
    const [item]=await this.savedRecipients(agent,customer,option,id);
    if(!item?.reference)throw error('Editable beneficiary unavailable.',404);
    return item;
  }
  async adminSavedRecipients(admin:string,customer:string){
    if(!uuid.test(customer))throw error('Invalid customer reference.',400);
    return this.asOperator('',async db=>{
      const scope=await db.query("SELECT 1 FROM npay_private.directory_codes($1,'customers',ARRAY[$2::uuid])",[admin,customer]);
      if(!scope.rowCount)throw error('Customer unavailable.',404);
      await db.query("SELECT set_config('npay.directory_admin',$1,true)",[admin]);
      const {rows}=await db.query('SELECT id,agent_id,request_key,option_id,recipient_instruction FROM npay_app.available_delivery_recipients WHERE customer_id=$1 ORDER BY observed_at DESC,id DESC LIMIT 100',[customer]);
      const key=await onboardingKey(db);
      const seen=new Set<string>();
      return rows.flatMap(row=>{
        const {legalName,reference}=readInstruction(key,row);
        const identity=JSON.stringify([row.option_id,legalName,reference]);
        if(seen.has(identity))return [];
        seen.add(identity);
        return [{id:row.id,legalName,maskedReference:'•••• '+reference.slice(-4)}];
      });
    });
  }
  async recipientSummary(id:string,admin:string){
    if(!uuid.test(id))throw error('Request not found.',404);
    const row=await this.asOperator(admin,async db=>(await db.query(
      `SELECT d.agent_id,d.request_key,d.recipient_instruction FROM npay_app.finxplor_sandbox_drafts d
       WHERE d.id=$2 AND d.recipient_instruction IS NOT NULL AND ${adminDraftScope}`,[admin,id])).rows[0]);
    if(!row)throw error('Request not found.',404);
    const {legalName,reference,purpose}=readInstruction(await onboardingKey(this.pool),row);
    return {legalName,maskedReference:'•••• '+reference.slice(-4),purpose};
  }
  async review(id:string,admin:string,body:unknown) {
    if(!record(body)||Object.keys(body).length!==1||(body.decision!=='REVIEWED'&&body.decision!=='DECLINED'))
      throw error('Choose a valid review decision.',400);
    if(!uuid.test(id))throw error('Transfer draft not found.',404);
    return this.asOperator(admin,async db=>{
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[id]);
      const authorized=await db.query(`SELECT 1 FROM npay_app.finxplor_sandbox_drafts d WHERE d.id=$2 AND ${adminDraftScope}`,[admin,id]);
      if(!authorized.rowCount)throw error('Transfer draft not found.',404);
      if(this.trial&&(await db.query('SELECT 1 FROM npay_app.finxplor_trial_orders WHERE draft_id=$1',[id])).rowCount)
        throw error('This draft has entered the transfer approval workflow.',409);
      await db.query(`INSERT INTO npay_app.finxplor_sandbox_reviews(draft_id,agent_id,reviewer_id,decision)
        SELECT id,agent_id,$2,$3 FROM npay_app.finxplor_sandbox_drafts WHERE id=$1 AND agent_id<>$2
        ON CONFLICT(draft_id) DO NOTHING`,[id,admin,body.decision]);
      const {rows:[row]}=await db.query<Row>(selectDraft+' WHERE d.id=$1',[id]);
      if(!row)throw error('Transfer draft not found.',404);
      const draft=present(row);
      if(draft.review!==body.decision)throw error('The review conflicts with the recorded decision.',409);
      return draft;
    });
  }
  async readiness(id:string,agent:string){
    const draft=await this.find(id,agent);
    if(draft.customerId)return {id,environment:'sandbox',submittable:false,blockers:['CUSTOMER_PAYOUT_UNAVAILABLE']};
    if(this.trial){
      const previous=await this.trial.status(id,agent);
      if(previous)return {id,environment:'sandbox',trial:previous,submittable:false,blockers:[]};
      if(this.trial.enabled){
        try{return {id,environment:'sandbox',...await this.trial.readiness(id,agent)};}
        catch(e){return {id,environment:'sandbox',submittable:false,blockers:[this.trialCode(e)]};}
      }
    }
    return submissionReadiness(draft);
  }
  private trialCode(e:unknown){
    if(e instanceof Error&&/^[A-Z][A-Z0-9_]{1,60}$/.test(e.message))return e.message;
    if((e as {code?:string})?.code==='23505')return 'RESERVATION_OR_REFERENCE_CONFLICT';
    return 'TRIAL_CHECK_UNAVAILABLE';
  }
  async submit(id:string,agent:string,body:unknown,key:unknown){
    const check=await this.readiness(id,agent);
    if(!this.trial||(!check.submittable&&!('trial' in check)))throw new HttpException({...check,message:'Sandbox submission requirements are outstanding.'},409);
    if(!record(body)||Object.keys(body).length!==1||typeof body.termsDigest!=='string')throw error('Supply the reviewed terms digest.',400);
    try{return await this.trial.submit(id,agent,body.termsDigest,key);}
    catch(e){throw error(this.trialCode(e),409);}
  }
  async trialStatus(id:string,actor:string){
    if(!uuid.test(id))throw error('Unknown trial.',404);
    return {trial:await this.trial?.status(id,actor)??null};
  }
  async trialBinding(id:string,actor:string){
    if(!this.trial||!uuid.test(id))throw error('Unknown trial.',404);
    try{return await this.trial.binding(id,actor);}catch(e){throw error(this.trialCode(e),409);}
  }
  async trialDecision(id:string,checker:string,body:unknown){
    if(this.trial&&uuid.test(id)&&record(body)&&Object.keys(body).length===1&&body.decision==='RECHECK'){
      try{return await this.trial.resumeLookup(id,checker);}catch(e){throw error(this.trialCode(e),409);}
    }
    if(!this.trial||!uuid.test(id)||!record(body)||Object.keys(body).length!==2||
      typeof body.termsDigest!=='string'||!['APPROVE','DECLINE'].includes(String(body.decision)))throw error('Invalid trial decision.',400);
    try{return await this.trial.decide(id,checker,body.termsDigest,body.decision);}
    catch(e){throw error(this.trialCode(e),409);}
  }
}
