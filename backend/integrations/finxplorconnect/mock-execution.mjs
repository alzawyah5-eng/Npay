import {createHash} from 'node:crypto';
import {decodeCreateResponse} from './client.mts';
import {prepareCreateRequest,scaledDecimal} from './transfers.mts';
import {timestamp} from './discovery.mts';
import {mockAccount,scoped} from './monitor.mjs';

const digest=value=>createHash('sha256').update(value).digest();
const uuid=/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const positive=v=>typeof v==='string'&&/^[1-9]\d{0,17}$/.test(v);
function authenticateFixture(terms){
  const {approval:a,input}=terms;
  if(terms.environment!=='mock'||terms.account!==mockAccount||input.source.currency!=='USD'||
     !uuid.test(terms.intent)||!uuid.test(input.idempotencyKey)||!uuid.test(terms.capacity)||
     !a||!uuid.test(a.maker)||!uuid.test(a.checker)||a.maker===a.checker||
     !['merchant','route','kyc','beneficiary','consent','payment','compliance','operatorMfa','funding'].every(k=>a[k]===true))
    throw Error('MOCK_AUTHORIZATION_REQUIRED');
  const methods={BDT:['COTC'],PKR:['BankAccount'],INR:['BankAccount','UPI']};
  const countries={BDT:'BD',PKR:'PK',INR:'IN'};
  if(!Object.hasOwn(methods,input.destination)||!methods[input.destination].includes(input.deliveryMethod)||
      input.beneficiary.countryCodeIso2!==countries[input.destination]||!positive(a.maxTotalMinor)||
      !positive(a.totalMinor)||BigInt(a.totalMinor)>BigInt(a.maxTotalMinor)||!positive(a.receiveMinor)||!positive(input.source.amountMinor)||
      typeof a.feeMinor!=='string'||!/^(0|[1-9]\d{0,17})$/.test(a.feeMinor)||
      BigInt(a.totalMinor)!==BigInt(input.source.amountMinor)+BigInt(a.feeMinor)||scaledDecimal(a.rate,18)<=0n)
    throw Error('MOCK_TERMS_INVALID');
  timestamp(a.expiresAt);
}
// No socket, URL or injectable HTTP client. The caller supplies synthetic response bytes in memory.
// Each claim is committed before those bytes can be processed as a mock acknowledgement.
export async function rehearseCreate(pool,terms,fixtureResponse){
  terms=structuredClone(terms);
  authenticateFixture(terms);
  const wire=prepareCreateRequest(terms.input),a=terms.approval;
  const fingerprint=digest(JSON.stringify([wire.body,terms.capacity,a.maker,a.checker,a.expiresAt,a.rate,a.receiveMinor,a.feeMinor,a.totalMinor,a.maxTotalMinor]));
  const claim=await scoped(pool,mockAccount,async db=>{
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,1))',[mockAccount]);
    const prior=await db.query(`SELECT id,intent,request_key,request_digest FROM npay_app.finxplor_mock_attempts
      WHERE account_id=$1 AND (intent=$2 OR request_key=$3)`,[mockAccount,terms.intent,terms.input.idempotencyKey]);
    if(prior.rowCount){
      const row=prior.rows[0];
      if(prior.rowCount!==1||row.intent!==terms.intent||row.request_key!==terms.input.idempotencyKey||!row.request_digest.equals(fingerprint))throw Error('IDEMPOTENCY_CONFLICT');
      return {id:row.id,claimed:false};
    }
    const reserved=await db.query(`UPDATE npay_app.finxplor_mock_capacity SET available_minor=available_minor-$3,provider_minor=provider_minor-$3
      WHERE account_id=$1 AND id=$2 AND currency='USD' AND available_minor>=$3 AND provider_minor>=$3 AND clock_timestamp()<$4::timestamptz RETURNING id`,
      [mockAccount,terms.capacity,a.totalMinor,a.expiresAt]);
    if(!reserved.rowCount)throw Error('MOCK_RESERVATION_DENIED');
    const {rows:[row]}=await db.query(`INSERT INTO npay_app.finxplor_mock_attempts(account_id,intent,request_key,request_digest,capacity_id,reserved_minor)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,[mockAccount,terms.intent,terms.input.idempotencyKey,fingerprint,terms.capacity,a.totalMinor]);
    await db.query(`INSERT INTO npay_app.finxplor_mock_terms
      (attempt_id,account_id,maker_id,checker_id,receive_currency,method,source_minor,fee_minor,debit_minor,receive_minor,rate,debit_limit_minor,expires_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [row.id,mockAccount,a.maker,a.checker,terms.input.destination,terms.input.deliveryMethod,terms.input.source.amountMinor,
       a.feeMinor,a.totalMinor,a.receiveMinor,a.rate,a.maxTotalMinor,a.expiresAt]);
    return {id:row.id,claimed:true};
  });
  if(!claim.claimed)return mockResult(pool,claim.id);
  let reason='OUTCOME_UNKNOWN';
  if(typeof fixtureResponse==='string'){
    let result;
    try{
      result=await decodeCreateResponse(new Response(fixtureResponse),terms.input);
    }catch(e){reason=e?.message==='TRANSFER_MISMATCH'?'REFERENCE_CONFLICT':'UNREADABLE_ACK';}
    if(result){
      if(result.receive.amountMinor!==a.receiveMinor)result.mismatches.push('RECEIVING_AMOUNT');
      if(result.fee.amountMinor!==a.feeMinor)result.mismatches.push('FEE');
      if(result.totalDebit.amountMinor!==a.totalMinor)result.mismatches.push('TOTAL_DEBIT');
      if(scaledDecimal(result.exchangeRate,18)!==scaledDecimal(a.rate,18))result.mismatches.push('EXCHANGE_RATE');
      try{await scoped(pool,mockAccount,db=>db.query(`INSERT INTO npay_app.finxplor_mock_results
        (attempt_id,account_id,transaction_id,resource_id,provider_status,source_currency,receive_currency,
         principal_minor,fee_minor,total_minor,receive_minor,rate,previous_minor,current_minor,exceptions)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [claim.id,mockAccount,result.transactionId,result.resourceId,result.providerStatus,result.principal.currency,result.receive.currency,
         result.principal.amountMinor,result.fee.amountMinor,result.totalDebit.amountMinor,result.receive.amountMinor,result.exchangeRate,
         result.previous.amountMinor,result.current.amountMinor,result.mismatches]));
      }catch(e){
        if(e?.code!=='23505')throw e;
        reason='REFERENCE_CONFLICT';
      }
      if(reason!=='REFERENCE_CONFLICT')return mockResult(pool,claim.id);
    }
  }
  await scoped(pool,mockAccount,db=>db.query(`INSERT INTO npay_app.finxplor_mock_exceptions(attempt_id,account_id,reason,evidence_digest)
      VALUES($1,$2,$3,$4)`,[claim.id,mockAccount,reason,typeof fixtureResponse==='string'?digest(fixtureResponse):null]));
  return mockResult(pool,claim.id);
}
export async function mockResult(pool,id){
  return scoped(pool,mockAccount,async db=>{
    const {rows:[row]}=await db.query(`SELECT a.id,r.transaction_id,r.exceptions,r.provider_status,e.reason FROM npay_app.finxplor_mock_attempts a
      LEFT JOIN npay_app.finxplor_mock_results r ON r.attempt_id=a.id LEFT JOIN npay_app.finxplor_mock_exceptions e ON e.attempt_id=a.id
      WHERE a.id=$1 AND a.account_id=$2`,[id,mockAccount]);
    if(!row)throw Error('UNKNOWN_MOCK_ATTEMPT');
    const state=row.transaction_id?(row.exceptions.length||row.provider_status!=='Processing'?'MANUAL_REVIEW':'PROCESSING'):
      row.reason&&row.reason!=='OUTCOME_UNKNOWN'?'MANUAL_REVIEW':'OUTCOME_UNKNOWN';
    return {id,state,reference:row.transaction_id,exceptions:row.exceptions??(row.reason?[row.reason]:[])};
  });
}
