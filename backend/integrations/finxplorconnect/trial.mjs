import {randomUUID} from 'node:crypto';
import {sandboxAccount,claimReadSlot,configuredReads} from './monitor.mjs';
import {sandboxOrigin,readSettings} from './settings.mts';
import {FinxplorError,readEnvelope} from './client.mts';
import {WireNumber,numericToken,readCreation,scaledDecimal} from './transfers.mts';
import {hash,trialEvidence,evidenceFields,TrialError,requireTrial} from './trial-qualification.mjs';

const worker=null;
async function transaction(pool,actor,work){
  const db=await pool.connect();
  try{
    await db.query('BEGIN');
    if(actor)await db.query("SELECT set_config('npay.finxplor_actor',$1,true)",[actor]);
    else await db.query("SELECT set_config('npay.finxplor_account',$1,true)",[sandboxAccount]);
    const result=await work(db);
    await db.query('COMMIT');return result;
  }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
}
const orderSql='SELECT * FROM npay_app.finxplor_trial_orders WHERE draft_id=$1';
async function one(db,sql,values){return (await db.query(sql,values)).rows[0];}
async function event(db,id,kind,actor,amount=null,evidence={}){
  await db.query('INSERT INTO npay_app.finxplor_trial_events(draft_id,kind,actor_id,usd_minor,evidence) VALUES($1,$2,$3,$4,$5)',
    [id,kind,actor,amount,evidence]);
}
function visible(o){
  const a=o.actual;
  const actual=a?{principal:a.principal,fee:a.fee,totalDebit:a.totalDebit,receive:a.receive,exchangeRate:a.exchangeRate,
    walletDebit:{currency:'USD',amountMinor:(BigInt(a.previous.amountMinor)-BigInt(a.current.amountMinor)).toString()}}:null;
  return {id:o.draft_id,state:o.state,termsDigest:o.terms_digest,currency:o.currency,sourceMinor:o.source_minor,
    receiveMinor:o.receive_minor,feeMinor:o.fee_minor,debitMinor:o.debit_minor,maxDebitMinor:o.max_debit_minor,
    rate:o.rate,expiresAt:o.expires_at,providerReference:o.provider_ref,lastCode:o.last_code,actual};
}
function safeCode(e){
  if(e.code==='23505')return 'REFERENCE_CONFLICT';
  if(e instanceof FinxplorError||e instanceof TrialError||/^[A-Z][A-Z_0-9]{1,60}$/.test(e.message))return e.message;
  return 'TRIAL_CHECK_UNAVAILABLE';
}
function compareActual(order,actual){
  const mismatches=[...actual.mismatches];
  for(const [key,value] of [['principal',order.source_minor],['fee',order.fee_minor],['totalDebit',order.debit_minor],['receive',order.receive_minor]])
    if(actual[key].amountMinor!==value)mismatches.push(key);
  if(scaledDecimal(actual.exchangeRate,18)!==scaledDecimal(order.rate,18))mismatches.push('rate');
  return mismatches;
}
function identities(data,order){
  return typeof data.beneficiary?.id==='string'&&hash(data.beneficiary.id)===order.beneficiary_digest&&
    typeof data.sender?.id==='string'&&hash(data.sender.id)===order.sender_digest;
}
function amounts(result){
  return {principal:result.principal,fee:result.fee,totalDebit:result.totalDebit,receive:result.receive,
    exchangeRate:result.exchangeRate,previous:result.previous,current:result.current};
}
function validReference(value){
  return typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/.test(value)&&!['quote','payout-routes'].includes(value);
}
function replay(row,digest){
  requireTrial(row.terms_digest===digest,'TRIAL_IDEMPOTENCY_CONFLICT');return visible(row);
}
async function change(db,id,state,code){
  await db.query('UPDATE npay_app.finxplor_trial_orders SET state=$2,last_code=$3,lease=NULL,due_at=clock_timestamp() WHERE draft_id=$1',[id,state,code]);
}

// Dependencies are passed by the test host only. The installed API and worker use the pinned sandbox origin.
export function createTrialWorkflow(pool,env,dependencies={}){
  const {transport=fetch,loadEnvelope,loadFixtures}=dependencies;
  const settings=readSettings(env),authority=trialEvidence(env,{loadEnvelope,loadFixtures});
  const enabled=env.FINXPLOR_EXECUTION_ENABLED==='true'&&settings.enabled;
  const read=()=>dependencies.reads??configuredReads(env,pool,transport);
  const order=(id,actor)=>transaction(pool,actor,db=>one(db,orderSql,[id]));
  const draft=(id,actor)=>transaction(pool,actor,async db=>{
    const row=await one(db,`SELECT d.*,r.decision,trim_scale(p.rate)::text AS agent_rate FROM npay_app.finxplor_sandbox_drafts d
      LEFT JOIN npay_app.finxplor_sandbox_reviews r ON r.draft_id=d.id
      LEFT JOIN npay_app.agent_exchange_rates p ON p.id=d.agent_rate_id WHERE d.id=$1`,[id]);
    requireTrial(row&&row.decision!=='DECLINED','DRAFT_UNAVAILABLE');return row;
  });
  async function checks(d,q){
    requireTrial(enabled,'SANDBOX_TRIAL_DISABLED');
    const api=read(),options=await api.merchantTransferOptions();
    requireTrial(options.some(o=>o.optionId===d.option_id&&o.currency===d.receive_currency&&o.deliveryMethod===d.delivery_method),'DESTINATION_PERMISSION_REQUIRED');
    const rate=await api.exchangeRate('USD/'+d.receive_currency);
    requireTrial(rate.validity==='CURRENT','CURRENT_RATE_REQUIRED');
    const wallet=await api.wallet(),debit=BigInt(q.t.debitMinor);
    requireTrial(wallet.currency==='USD'&&wallet.status.toLowerCase()==='active'&&
      [wallet.available,wallet.balance,wallet.limits.daily,wallet.limits.monthly,...(wallet.limits.perTransaction?[wallet.limits.perTransaction]:[])]
        .every(v=>BigInt(v.amountMinor)>=debit),'AVAILABLE_FUNDS_OR_LIMIT_REQUIRED');
    requireTrial(Date.parse(q.t.expiresAt)>Date.now(),'TRIAL_TERMS_EXPIRED');
    return {availableMinor:wallet.available.amountMinor,balanceMinor:wallet.balance.amountMinor,rateObservedAt:rate.observedAt,rateValidUntil:rate.validUntil,
      observedAt:new Date().toISOString(),optionId:d.option_id};
  }
  async function readiness(id,actor){
    const existing=await order(id,actor);
    if(existing)return {submittable:false,blockers:[],trial:visible(existing)};
    requireTrial(enabled,'SANDBOX_TRIAL_DISABLED');
    const d=await draft(id,actor), q=await authority.terms(d);
    return {submittable:true,blockers:[],terms:{digest:q.digest,sourceMinor:q.t.sourceMinor,feeMinor:q.t.feeMinor,
      debitMinor:q.t.debitMinor,maxDebitMinor:q.t.maxDebitMinor,currency:q.t.currency,receiveMinor:q.t.receiveMinor,expiresAt:q.t.expiresAt}};
  }
  async function submit(id,agent,digest,key){
    requireTrial(key===id&&typeof digest==='string','ORIGINAL_KEY_AND_TERMS_REQUIRED');
    const existing=await order(id,agent);
    if(existing)return replay(existing,digest);
    requireTrial(enabled,'SANDBOX_TRIAL_DISABLED');
    const d=await draft(id,agent),q=await authority.terms(d),t=q.t;
    requireTrial(t.agentId===agent&&digest===q.digest,'TRIAL_BINDING_MISMATCH');
    return transaction(pool,agent,async db=>{
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[id]);
      requireTrial(!await one(db,"SELECT 1 FROM npay_app.finxplor_sandbox_reviews WHERE draft_id=$1 AND decision='DECLINED'",[id]),'DRAFT_UNAVAILABLE');
      const result=await db.query(`INSERT INTO npay_app.finxplor_trial_orders
        (draft_id,agent_id,checker_id,terms_digest,body_digest,account_digest,beneficiary_digest,sender_digest,
         funding_ref,expires_at,source_minor,currency,receive_minor,fee_minor,debit_minor,max_debit_minor,rate,state)
        SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'AWAITING_CHECKER'
        WHERE clock_timestamp()<$10::timestamptz ON CONFLICT(draft_id) DO NOTHING RETURNING *`,
        [id,agent,t.checkerId,digest,q.bodyDigest,t.accountDigest,t.beneficiaryDigest,t.senderDigest,t.fundingRef,t.expiresAt,
         t.sourceMinor,t.currency,t.receiveMinor,t.feeMinor,t.debitMinor,t.maxDebitMinor,t.rate]);
      if(result.rowCount)await event(db,id,'REQUESTED',agent,null,{termsDigest:digest,signature:q.signature,
        qualification:Object.fromEntries(evidenceFields.map(field=>[field,t[field]]))});
      const row=result.rows[0]??await one(db,orderSql,[id]);requireTrial(row,'TRIAL_TERMS_EXPIRED');
      return replay(row,digest);
    });
  }
  async function decide(id,checker,digest,decision){
    requireTrial(['APPROVE','DECLINE'].includes(decision),'INVALID_TRIAL_DECISION');
    const previous=await order(id,checker);
    requireTrial(previous&&previous.checker_id===checker&&previous.agent_id!==checker,'INDEPENDENT_CHECKER_REQUIRED');
    function decided(row){
      replay(row,digest);
      if(row.state==='AWAITING_CHECKER')return null;
      requireTrial((decision==='DECLINE')===(row.state==='DECLINED'),'TRIAL_DECISION_CONFLICT');return visible(row);
    }
    const before=decided(previous);if(before)return before;
    let evidence={};
    if(decision==='APPROVE'){
      const d=await draft(id,checker),q=await authority.terms(d);
      requireTrial(digest===q.digest,'TRIAL_BINDING_MISMATCH');
      evidence=await checks(d,q);
    }
    return transaction(pool,checker,async db=>{
      // The checker's UPDATE policy only covers pending instructions. A competing committed
      // decision can therefore disappear from FOR UPDATE while remaining visible for exact replay.
      const locked=await one(db,orderSql+' FOR UPDATE',[id]);
      const row=locked??await one(db,orderSql,[id]);requireTrial(row,'TRIAL_UNAVAILABLE');
      const after=decided(row);if(after)return after;
      requireTrial(locked,'TRIAL_UNAVAILABLE');
      if(decision==='APPROVE'){
        requireTrial(await one(db,'SELECT 1 WHERE clock_timestamp()<$1::timestamptz',[row.expires_at]),'TRIAL_TERMS_EXPIRED');
        await change(db,id,'QUEUED',null);
        await event(db,id,'RESERVED',checker,row.debit_minor,{...evidence,termsDigest:digest,fundingRef:row.funding_ref});
      }else{await change(db,id,'DECLINED',null);await event(db,id,'DECLINED',checker);}
      return visible(await one(db,orderSql,[id]));
    });
  }
  async function provider(path,body,beforeSend){
    requireTrial(settings.enabled&&(!body||enabled),'SANDBOX_TRIAL_DISABLED');
    requireTrial(authority.account&&process.env.NODE_TLS_REJECT_UNAUTHORIZED!=='0','SANDBOX_TLS_REQUIRED');
    await (dependencies.reserveSlot??claimReadSlot)(pool,sandboxAccount);
    if(beforeSend)await beforeSend();
    const response=await transport(new URL(path,sandboxOrigin),{method:body?'POST':'GET',credentials:'omit',redirect:'error',
      cache:'no-store',signal:AbortSignal.timeout(settings.timeout),headers:{'x-api-key':env.FINXPLOR_SANDBOX_API_KEY,
      Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},body});
    return readEnvelope(response);
  }
  async function claim(){
    return transaction(pool,worker,async db=>{
      const token=randomUUID();
      return one(db,`WITH candidate AS (SELECT draft_id FROM npay_app.finxplor_trial_orders
        WHERE state IN ('QUEUED','OUTCOME_UNKNOWN','PROCESSING') AND due_at<=clock_timestamp()
        ORDER BY due_at,draft_id LIMIT 1 FOR UPDATE SKIP LOCKED)
        UPDATE npay_app.finxplor_trial_orders o SET lease=$1,due_at=clock_timestamp()+interval '90 seconds'
        FROM candidate c WHERE o.draft_id=c.draft_id RETURNING o.*`,[token]);
    });
  }
  async function owned(db,o){
    const current=await one(db,orderSql+' FOR UPDATE',[o.draft_id]);
    requireTrial(current?.lease===o.lease,'TRIAL_LEASE_LOST');return current;
  }
  async function finish(o,state,code,{actual,ref,kind,amount,details={}}={}){
    return transaction(pool,worker,async db=>{
      const current=await owned(db,o);
      requireTrial(current.state==='QUEUED'||!['QUEUED','EXPIRED'].includes(state),'TRIAL_LEASE_LOST');
      requireTrial(!ref||!current.provider_ref||current.provider_ref===ref,'REFERENCE_CONFLICT');
      await db.query(`UPDATE npay_app.finxplor_trial_orders SET state=$2,last_code=$3,lease=NULL,provider_ref=coalesce(provider_ref,$4),
        actual=coalesce($5::jsonb,actual),polls=polls+1,
        due_at=clock_timestamp()+least(3600,30*(1<<least(polls,6)))*interval '1 second' WHERE draft_id=$1`,
        [o.draft_id,state,code,ref??null,actual??null]);
      await event(db,o.draft_id,kind??state,null,amount??null,{code,...details,...(actual?{actual}:{}),...(ref?{providerReference:ref}:{})});
      return state;
    });
  }
  async function runOnce(){
    const o=await claim();if(!o)return null;
    let dispatched=o.state!=='QUEUED';
    try{
      requireTrial(o.account_digest===authority.account,'TRIAL_ACCOUNT_CHANGED');
      if(!dispatched){
        if(Date.parse(o.expires_at)<=Date.now())return await finish(o,'EXPIRED','TERMS_EXPIRED',{kind:'RELEASED',amount:o.debit_minor});
        const d=await draft(o.draft_id,o.agent_id),q=await authority.terms(d);
        requireTrial(q.digest===o.terms_digest,'TRIAL_BINDING_MISMATCH');
        const snapshot=await checks(d,q);
        const ack=await provider(q.wire.path,q.wire.body,async()=>{
          await transaction(pool,worker,async db=>{
            const row=await owned(db,o);
            requireTrial(row.state==='QUEUED'&&Date.parse(row.expires_at)>Date.now(),'TRIAL_TERMS_EXPIRED');
            requireTrial(Date.parse(snapshot.rateValidUntil)>Date.now()&&Date.now()-Date.parse(snapshot.observedAt)<=30000,'CURRENT_RATE_REQUIRED');
            await db.query("UPDATE npay_app.finxplor_trial_orders SET state='OUTCOME_UNKNOWN' WHERE draft_id=$1",[o.draft_id]);
            await event(db,o.draft_id,'DISPATCH_CLAIM',null,null,{...snapshot,bodyDigest:o.body_digest});
          });
          dispatched=true;
        });
        const ref=ack.data?.transactionId;
        requireTrial(validReference(ref)&&ack.resourceId===ref,'ORIGINAL_REFERENCE_REQUIRED');
        let result;
        try{result=readCreation(ack,q.input);}catch(e){
          if(e.message==='TRANSFER_MISMATCH'||(ack.data.sender&&hash(String(ack.data.sender.id))!==o.sender_digest)||
            (ack.data.beneficiary&&hash(String(ack.data.beneficiary.id))!==o.beneficiary_digest))
            return await finish(o,'MANUAL_REVIEW','ACK_MISMATCH',{ref,details:{ackDigest:hash(JSON.stringify(ack))}});
          return await finish(o,'OUTCOME_UNKNOWN','INCOMPLETE_ACK',{ref,details:{ackDigest:hash(JSON.stringify(ack))}});
        }
        const actual=amounts(result);
        const issues=compareActual(o,result);
        if(!identities(ack.data,o))issues.push('PARTY_MISMATCH');
        return await finish(o,issues.length?'MANUAL_REVIEW':'PROCESSING',issues.length?'ACK_MISMATCH':'ACKNOWLEDGED',
          {actual,ref,details:{issues,providerStatus:result.providerStatus}});
      }
      let ref=o.provider_ref,recovery;
      if(!ref){recovery=await authority.recovery(o);ref=recovery.providerRef;}
      requireTrial(validReference(ref),'REFERENCE_CONFLICT');
      const reply=await provider('/api/v1/transfers/'+ref),row=reply.data?.transaction;
      requireTrial(row?.transactionId===ref&&identities(row,o),'STATUS_IDENTITY_MISMATCH');
      requireTrial(row.idempotencyKey===undefined||row.idempotencyKey===o.draft_id,'REFERENCE_CONFLICT');
      if(row.status==='Processing')return await finish(o,'PROCESSING','PROVIDER_PENDING',{ref});
      if(row.status==='Failed'){
        recovery??=await authority.recovery(o);
        requireTrial(recovery.providerRef===ref&&recovery.noDebit===true&&recovery.noPayout===true&&!o.actual,'NO_DEBIT_EVIDENCE_REQUIRED');
        if(row.wallet)requireTrial(scaledDecimal(numericToken(row.wallet.previousBalance),2)===scaledDecimal(numericToken(row.wallet.currentBalance),2),'CONFLICTING_WALLET_MOVEMENT');
        if(recovery.walletMinor)requireTrial(recovery.walletMinor.previousBalance===recovery.walletMinor.currentBalance,'CONFLICTING_WALLET_MOVEMENT');
        return await finish(o,'FAILED','VERIFIED_NO_DEBIT',{ref,kind:'RELEASED',amount:o.debit_minor,details:{providerEvidence:recovery.providerEvidence}});
      }
      requireTrial(row.status==='Completed','UNKNOWN_FINAL_STATUS');
      // A wallet pair from this same acknowledged order or an independently attested original-reference recovery.
      // Reuse the exact create decoder to compare final detail pricing and the evidenced wallet movement.
      if(!o.actual&&!row.wallet&&!recovery)recovery=await authority.recovery(o);
      const wallet=o.actual?{previousBalance:o.actual.previous.amountMinor,currentBalance:o.actual.current.amountMinor}:recovery?.walletMinor;
      let verifiedWallet=row.wallet;
      if(wallet){
        requireTrial([wallet.previousBalance,wallet.currentBalance].every(x=>typeof x==='string'&&/^\d{1,19}$/.test(x)),'WALLET_EVIDENCE_REQUIRED');
        verifiedWallet=Object.fromEntries(Object.entries(wallet).map(([k,v])=>[k,new WireNumber((BigInt(v)/100n)+'.'+(BigInt(v)%100n).toString().padStart(2,'0'))]));
      }
      requireTrial(verifiedWallet,'WALLET_EVIDENCE_REQUIRED');
      const result=readCreation({success:true,resourceId:ref,data:{...row,wallet:row.wallet??verifiedWallet}},
        {source:{currency:'USD',amountMinor:o.source_minor},destination:o.currency});
      const issues=compareActual(o,result),actual=amounts(result);
      if(row.wallet&&wallet){
        if(wallet.previousBalance!==result.previous.amountMinor||wallet.currentBalance!==result.current.amountMinor)
          issues.push('FINAL_WALLET_MISMATCH');
      }
      return await finish(o,issues.length?'MANUAL_REVIEW':'COMPLETED',issues.length?'FINAL_AMOUNT_MISMATCH':'RECONCILED',
        {ref,actual,kind:issues.length?'MANUAL_REVIEW':'CONSUMED',amount:issues.length?null:o.debit_minor,details:{issues,providerStatus:row.status,
          recoveryEvidence:recovery?.providerEvidence??null}});
    }catch(e){
      if(e.message==='TRIAL_LEASE_LOST')return 'LEASE_LOST';
      const code=safeCode(e);
      const transient=(e instanceof FinxplorError&&[0,429,500,502,503,504].includes(e.status))||
        e instanceof TypeError||e?.name==='TimeoutError'||['SYS_001','BUS_011','ORIGINAL_REFERENCE_REQUIRED'].includes(code);
      const state=!dispatched?'QUEUED':transient&&o.polls<24?(o.state==='PROCESSING'?'PROCESSING':'OUTCOME_UNKNOWN'):'MANUAL_REVIEW';
      // An indeterminate dispatch never returns to QUEUED. Unresolved orders retain the entire reservation.
      return finish(o,state,code,{details:{http:e instanceof FinxplorError?e.status:null}});
    }
  }
  async function resumeLookup(id,checker){
    return transaction(pool,worker,async db=>{
      const o=await one(db,orderSql+' FOR UPDATE',[id]);
      requireTrial(o&&o.checker_id===checker&&o.agent_id!==checker&&o.state==='MANUAL_REVIEW'&&
        ['SYS_001','HTTP_ERROR','TRIAL_CHECK_UNAVAILABLE','ORIGINAL_REFERENCE_REQUIRED','LOCAL_RATE_LIMIT','WALLET_EVIDENCE_REQUIRED','NO_DEBIT_EVIDENCE_REQUIRED'].includes(o.last_code),
        'LOOKUP_RESUME_UNAVAILABLE');
      await change(db,id,'OUTCOME_UNKNOWN','LOOKUP_RESUMED');
      await db.query('UPDATE npay_app.finxplor_trial_orders SET polls=0 WHERE draft_id=$1',[id]);
      await db.query("SELECT set_config('npay.finxplor_actor',$1,true)",[checker]);
      await event(db,id,'LOOKUP_RESUMED',checker);
      return visible(await one(db,orderSql,[id]));
    });
  }
  async function binding(id,checker){
    const d=await draft(id,checker),prepared=await authority.prepare(d);
    requireTrial(authority.account&&d.agent_id!==checker,'INDEPENDENT_CHECKER_REQUIRED');
    return {purpose:'npay-finxplor-terms-v1',origin:sandboxOrigin,accountDigest:authority.account,
      agentId:d.agent_id,checkerId:checker,draftId:id,bodyDigest:prepared.bodyDigest,
      currency:d.receive_currency,optionId:d.option_id,sourceMinor:d.source_minor};
  }
  async function openTrials(actor){
    return transaction(pool,actor,async db=>(await db.query("SELECT * FROM npay_app.finxplor_trial_orders WHERE checker_id=$1 AND state IN ('AWAITING_CHECKER','QUEUED','PROCESSING','MANUAL_REVIEW','OUTCOME_UNKNOWN') ORDER BY created_at,draft_id LIMIT 200",[actor])).rows.map(visible));
  }
  return {enabled,readiness,submit,decide,runOnce,resumeLookup,binding,openTrials,async status(id,actor){const o=await order(id,actor);return o?visible(o):null;}};
}
