import {HttpException, Inject, Injectable, Optional} from '@nestjs/common';
import {createTrialWorkflow} from '../../../integrations/finxplorconnect/trial.mjs';
import type {Pool,PoolClient} from 'pg';
import {FinxplorError, FinxplorReads} from '../../../integrations/finxplorconnect/client.mjs';
import {submissionReadiness} from '../../../integrations/finxplorconnect/preflight.mjs';
import {configuredReads,overview} from '../../../integrations/finxplorconnect/monitor.mjs';
import {readSettings} from '../../../integrations/finxplorconnect/settings.mjs';
import {currentAgentPrice,lockRate,publishRate,rateDirectory} from './agent-exchange-rates.js';

const error = (message:string, status:number) => new HttpException(message,status);
const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const fixture = /^TEST-[A-Z0-9][A-Z0-9_-]{0,39}$/;
const selectDraft = `SELECT d.id, d.request_key, d.option_id, d.institution, d.branch, d.delivery_method, d.source_minor::text,
    d.receive_currency, d.receive_minor::text, d.exchange_rate::text, d.sender_fixture, d.recipient_fixture,
    d.observed_at, d.quote_observation_id, r.decision, r.reviewed_at, d.agent_rate_id,
    p.source AS price_source,p.revision,trim_scale(p.rate)::text AS agent_rate,p.expires_at,
    round(d.source_minor*p.rate)::text AS agent_receive
  FROM npay_app.finxplor_sandbox_drafts d LEFT JOIN npay_app.finxplor_sandbox_reviews r ON r.draft_id=d.id
  LEFT JOIN npay_app.agent_exchange_rates p ON p.id=d.agent_rate_id`;
type Row = {id:string; request_key:string; option_id:string; institution:string; branch:string; delivery_method:string;
  source_minor:string; receive_currency:string; receive_minor:string; exchange_rate:string; sender_fixture:string|null;
  recipient_fixture:string|null; quote_observation_id:string|null; observed_at:Date; decision:'REVIEWED'|'DECLINED'|null; reviewed_at:Date|null;
  agent_rate_id:string|null;price_source:string;revision:number;agent_rate:string;expires_at:Date;agent_receive:string};
function present(r:Row) {
  const age=Date.now()-r.observed_at.getTime();
  return {id:r.id, environment:'sandbox', status:r.decision==='DECLINED'?'DECLINED':'AWAITING_FIRM_QUOTE',
    quoteOrigin:'Npay',npayQuoteId:r.quote_observation_id??r.id,providerQuoteId:null,customerPrice:null,
    agentPrice:r.agent_rate_id?{id:r.agent_rate_id,source:r.price_source,revision:r.revision,rate:r.agent_rate,
      expiresAt:r.expires_at,receive:{currency:r.receive_currency,amountMinor:r.agent_receive}}:null,
    observationFresh:age>=0&&age<readSettingsForFreshness()*1000,
    review:r.decision, reviewedAt:r.reviewed_at, optionId:r.option_id,institution:r.institution,branch:r.branch,
    deliveryMethod:r.delivery_method, source:{currency:'USD' as const,amountMinor:r.source_minor},
    receive:{currency:r.receive_currency,amountMinor:r.receive_minor}, exchangeRate:r.exchange_rate,
    fee:null,totalDebit:null,pricing:'indicative',observedAt:r.observed_at,
    senderFixture:r.sender_fixture,recipientFixture:r.recipient_fixture};
}
function readSettingsForFreshness(){
  try{return readSettings(process.env).freshness;}catch{return 0;}
}
const record = (v:unknown):v is Record<string,unknown> => !!v && typeof v==='object' && !Array.isArray(v);
function draftInput(input:unknown,key:unknown) {
  if (typeof key!=='string'||!uuid.test(key)||!record(input)||
      Object.keys(input).some(k=>!['currency','optionId','amountMinor','senderFixture','recipientFixture','agentRateId'].includes(k)))
    throw error('Invalid sandbox transfer request.',400);
  const {currency,optionId,amountMinor,senderFixture=null,recipientFixture=null}=input;
  if ((currency!=='BDT'&&currency!=='PKR'&&currency!=='INR')||typeof optionId!=='string'||!/^[a-f0-9]{64}$/.test(optionId)||
      typeof amountMinor!=='string'||!/^[1-9]\d{0,11}$/.test(amountMinor)) throw error('Choose a transfer option and a positive USD amount.',400);
  if ((senderFixture===null)!==(recipientFixture===null)||
      (senderFixture!==null&&(typeof senderFixture!=='string'||!fixture.test(senderFixture)))||
      (recipientFixture!==null&&(typeof recipientFixture!=='string'||!fixture.test(recipientFixture))))
    throw error('Supply both TEST- fixture references or leave both blank.',400);
  const agentRateId=input.agentRateId;
  if(agentRateId!==undefined&&agentRateId!==null&&(typeof agentRateId!=='string'||!uuid.test(agentRateId)))
    throw error('Invalid published rate reference.',400);
  return {key,currency,optionId,amountMinor,senderFixture,recipientFixture,agentRateId} as const;
}

type ReadClient = Pick<FinxplorReads,'merchantCatalogue'|'quote'>;
export function sandboxReadClient(pool:Pool):ReadClient|null {
  try{return configuredReads(process.env,pool);}catch{return null;}
}

@Injectable()
export class FinxplorService {
  constructor(@Inject('NPAY_ACCOUNT_POOL') private readonly pool:Pool,
    @Inject('FINXPLOR_SANDBOX_READS') private readonly client:ReadClient|null,
    @Optional() @Inject('FINXPLOR_TRIAL') private readonly trial?:ReturnType<typeof createTrialWorkflow>) {}
  private catalogue?:{at:number; pending:ReturnType<ReadClient['merchantCatalogue']>};
  pricing(actor:string,admin=false){return this.asOperator(actor,db=>rateDirectory(db,admin,readSettingsForFreshness()));}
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
    if(!record(body)||Object.keys(body).some(k=>!['optionId','currency','amountMinor','agentRateId'].includes(k)))
      throw error('Invalid sandbox estimate request.',400);
    const {optionId,currency,amountMinor}=body;
    if(typeof amountMinor!=='string'||!/^[1-9]\d{0,11}$/.test(amountMinor)||
      typeof optionId!=='string'||!/^[a-f0-9]{64}$/.test(optionId)||
      (currency!=='BDT'&&currency!=='PKR'&&currency!=='INR'))
      throw error('Choose a listed option and a positive USD amount.',400);
    const catalogue=await this.routes();
    const option=[...catalogue.options,...catalogue.estimateOptions].find(o=>o.optionId===optionId&&o.currency===currency);
    if(!option)throw error('This option is no longer listed. Refresh the routes.',409);
    const quote=await this.read(c=>c.quote({currency:'USD',amountMinor},option.currency));
    const method=quote.methods.find(m=>m.deliveryMethod===option.deliveryMethod);
    if(!method)throw error('Finxplor did not return an estimate for this method.',409);
    const agentPrice=await this.asOperator(actor,db=>currentAgentPrice(db,currency,amountMinor,body.agentRateId));
    return {environment:'sandbox',pricing:'indicative',source:{currency:'USD',amountMinor},optionId,agentPrice,
      receive:method.receive,exchangeRate:method.exchangeRate,fee:null,totalDebit:null};
  }
  async create(agent:string,key:unknown,body:unknown) {
    const input=draftInput(body,key);
    const replay=async(db:PoolClient)=>{
      const {rows:[row]}=await db.query<Row>(selectDraft+' WHERE d.agent_id=$1 AND d.request_key=$2',[agent,input.key]);
      if(!row)return;
      if(row.option_id!==input.optionId||row.source_minor!==input.amountMinor||row.receive_currency!==input.currency||
         row.sender_fixture!==input.senderFixture||row.recipient_fixture!==input.recipientFixture||
         (input.agentRateId!==undefined&&row.agent_rate_id!==input.agentRateId))
        throw error('This request key already belongs to a different draft.',409);
      return present(row);
    };
    const previous=await this.asOperator(agent,replay);
    if(previous)return previous;
    const unavailable=()=>error('This sandbox delivery option is unavailable. Refresh the routes.',409);
    if(this.catalogue && Date.now()-this.catalogue.at<30_000 &&
       !(await this.catalogue.pending).options.some(o=>o.optionId===input.optionId&&o.currency===input.currency))throw unavailable();
    const options=(await this.routes(true)).options.filter(o=>o.optionId===input.optionId&&o.currency===input.currency);
    if(options.length!==1)throw unavailable();
    const option=options[0];
    const quote=await this.read(c=>c.quote({currency:'USD',amountMinor:input.amountMinor},input.currency));
    const prices=quote.methods.filter(m=>m.deliveryMethod===option.deliveryMethod);
    if(prices.length!==1)throw error('The sandbox could not price the selected delivery method.',409);
    const price=prices[0];
    return this.asOperator(agent,async db=>{
      await lockRate(db,input.currency,true);
      const agentPrice=await currentAgentPrice(db,input.currency,input.amountMinor,input.agentRateId);
      await db.query(`INSERT INTO npay_app.finxplor_sandbox_drafts
        (agent_id,request_key,option_id,institution,branch,delivery_method,source_currency,source_minor,receive_currency,
         receive_minor,exchange_rate,sender_fixture,recipient_fixture,quote_observation_id,observed_at,agent_rate_id)
        VALUES ($1,$2,$3,$4,$5,$6,'USD',$7,$8,$9,trim_scale($10::numeric),$11,$12,$13,coalesce($14::timestamptz,clock_timestamp()),$15)
        ON CONFLICT(agent_id,request_key) DO NOTHING`,
        [agent,input.key,option.optionId,option.label,option.branch,option.deliveryMethod,input.amountMinor,input.currency,
         price.receive.amountMinor,price.exchangeRate,input.senderFixture,input.recipientFixture,
         'npayQuoteId' in quote?quote.npayQuoteId:null,'observedAt' in quote?quote.observedAt:null,agentPrice?.id??null]);
      return (await replay(db))!;
    });
  }
  async list(actor:string,currency?:string,all=false) {
    if(currency!==undefined&&!['BDT','PKR','INR'].includes(currency))throw error('Unknown transfer destination.',400);
    const {rows}=await this.asOperator(actor,db=>db.query<Row>(selectDraft+
      ' WHERE ($1::uuid IS NULL OR d.agent_id=$1) AND ($2::text IS NULL OR d.receive_currency=$2) ORDER BY d.observed_at DESC,d.id DESC LIMIT 50',
      [all?null:actor,currency??null]));
    return rows.map(present);
  }
  async find(id:string,agent:string) {
    if(!uuid.test(id))throw error('Transfer draft not found.',404);
    const {rows:[row]}=await this.asOperator(agent,db=>db.query<Row>(selectDraft+' WHERE d.id=$1 AND d.agent_id=$2',[id,agent]));
    if(!row)throw error('Transfer draft not found.',404);
    return present(row);
  }
  async review(id:string,admin:string,body:unknown) {
    if(!record(body)||Object.keys(body).length!==1||(body.decision!=='REVIEWED'&&body.decision!=='DECLINED'))
      throw error('Choose a valid review decision.',400);
    if(!uuid.test(id))throw error('Transfer draft not found.',404);
    return this.asOperator(admin,async db=>{
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[id]);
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
