import {createHash,createHmac} from 'node:crypto';
import type {PoolClient} from 'pg';
import {commands} from '../../../database/persistence.mjs';
import {conforms,fields} from '../../../packages/contracts/dedicated.mjs';
import {sandboxRuntime} from '../../../packages/provider-photonpay/dispatch.mjs';

export class ApiFault extends Error {
  constructor(readonly status:number,readonly code:string,message:string){super(message);}
}
const invalid=()=>new ApiFault(400,'INVALID_REQUEST','Check the request fields.');
const unavailable=()=>new ApiFault(404,'RESOURCE_NOT_FOUND','The requested record is unavailable.');
type Scope={actor:string,org:string,agent:string|null};
type Page={time:string|null,id:string|null,limit:number,from:string|null,until:string|null};
export function pagination(query:Record<string,unknown>,paged:boolean):Page{
  if(Object.keys(query).some(k=>!paged||!['limit','cursor','from','until'].includes(k)))throw invalid();
  let from:string|null=null,until:string|null=null;
  if(query.from!==undefined||query.until!==undefined){
    const instant=(v:unknown)=>{
      if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString()!==v)throw invalid();
      return v;
    };
    from=instant(query.from);until=instant(query.until);if(from>=until)throw invalid();
  }
  let limit=25;
  if(query.limit!==undefined){
    if(typeof query.limit!=='string'||!/^([1-9][0-9]?|100)$/.test(query.limit))throw invalid();
    limit=Number(query.limit);
  }
  if(query.cursor===undefined)return {time:null,id:null,limit,from,until};
  if(typeof query.cursor!=='string'||!conforms(fields.cursor,query.cursor))throw invalid();
  try{
    const [time,id,windowKey,...rest]=JSON.parse(Buffer.from(query.cursor,'base64url').toString('utf8'));
    if(windowKey!==hash(JSON.stringify([from,until])).slice(0,16)||rest.length||typeof time!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(time)||!Number.isFinite(Date.parse(time))||!conforms(fields.uuid,id))throw invalid();
    return {time,id,limit,from,until};
  }catch{throw invalid();}
}
const asMoney=(currency:string,amountMinor:string)=>({currency,amountMinor});
const minor=(value:string)=>asMoney('AED',value);
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
function scopedKey(s:Scope,op:string,key:string){return hash(JSON.stringify([s.org,s.actor,op,key]));}
function intentId(s:Scope,op:string,key:string){
  const v=scopedKey(s,op,key);
  return [v.slice(0,8),v.slice(8,12),'8'+v.slice(13,16),'8'+v.slice(17,20),v.slice(20,32)].join('-');
}
function approvalKey(org:string,id:string,version:number,agent:string,kind:string,amount:string){
  return createHmac('sha256',Buffer.from(process.env.NPAY_LOOKUP_KEY!,'hex')).update(JSON.stringify(['npay.approve.v1',org,id,version,agent,kind,amount])).digest('hex');
}
const timeColumn="to_char(t.created_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS instant";
const views={
  beneficiaries:{from:'npay.beneficiaries t',columns:'t.customer_id,t.route,t.version',map:(v:any)=>({id:v.id,customerId:v.customer_id,route:v.route,version:v.version,createdAt:v.instant})},
  commissions:{from:'npay.commission_accruals t',columns:'t.transfer_id,t.amount_minor,t.reversed_minor',map:(v:any)=>({id:v.id,transferId:v.transfer_id,accrued:minor(v.amount_minor),reversed:minor(v.reversed_minor),createdAt:v.instant})},
  notifications:{from:'npay.allocation_notifications t',columns:'t.allocation_id,t.journal_id',map:(v:any)=>({id:v.id,allocationId:v.allocation_id,journalId:v.journal_id,createdAt:v.instant})},
  allocations:{from:'npay.allocations t',columns:'t.agent_id,t.kind,t.status,t.version,t.amount_minor',map:(v:any)=>({id:v.id,agentId:v.agent_id,kind:v.kind,status:v.status,version:v.version,amount:minor(v.amount_minor),createdAt:v.instant})},
  topups:{from:'npay.topup_requests t',columns:'t.agent_id,t.status,t.version,t.amount_minor',map:(v:any)=>({id:v.id,agentId:v.agent_id,status:v.status,version:v.version,amount:minor(v.amount_minor),createdAt:v.instant})},
  transfers:{from:'npay.transfers t JOIN npay.quotes q ON q.id=t.quote_id',columns:'t.status,t.version,q.send_minor,q.fee_minor,q.receive_minor,q.target_currency',
    map:(v:any)=>({id:v.id,reference:v.id,status:v.status,version:v.version,sendAmount:minor(v.send_minor),feeAmount:minor(v.fee_minor),recipientAmount:asMoney(v.target_currency,v.receive_minor),createdAt:v.instant})}
} as const;
async function readView(client:PoolClient,view:keyof typeof views,page:Page,id?:string,staff=false){
  const {from,columns,map}=views[view];
  // SQL identifiers and projections come exclusively from the literal descriptors above.
  // Staff membership alone does not confer organization-wide finance visibility.
  const participant='npay_private.principal_id() IN (t.maker_id,t.checker_id)';
  const scope=!staff?'true':view==='allocations'?participant:
    'EXISTS (SELECT FROM npay.allocations a WHERE a.topup_id=t.id AND npay_private.principal_id() IN (a.maker_id,a.checker_id))';
  const prefix='SELECT t.id,t.organization_id,'+timeColumn+','+columns+' FROM '+from+' WHERE '+scope;
  if(id){
    const record=(await client.query(prefix+' AND t.id=$1::uuid',[id])).rows[0];
    if(!record)throw unavailable();
    if(view==='allocations')return {...map(record),approvalKey:approvalKey(record.organization_id,record.id,record.version,record.agent_id,record.kind,record.amount_minor)};
    return map(record);
  }
  const {rows}=await client.query(prefix+' AND ($1::timestamptz IS NULL OR (t.created_at,t.id)<($1::timestamptz,$2::uuid)) AND ($4::timestamptz IS NULL OR t.created_at >= $4) AND ($5::timestamptz IS NULL OR t.created_at < $5) ORDER BY t.created_at DESC,t.id DESC LIMIT $3',[page.time,page.id,page.limit+1,page.from,page.until]);
  const last=rows[page.limit-1];
  const windowKey=hash(JSON.stringify([page.from,page.until])).slice(0,16);
  return {items:rows.slice(0,page.limit).map(row=>map(row)),nextCursor:rows.length>page.limit?Buffer.from(JSON.stringify([last.instant,last.id,windowKey])).toString('base64url'):null,
    ...(page.from?{period:{fromInclusive:page.from,untilExclusive:page.until,timeZone:'UTC'}}:{})};
}
const postingCommands:Record<string,string>={
  postAllocation:commands.postAllocation,issueCapacity:'SELECT * FROM npay_private.issue_capacity($1::uuid,$2::text)',
  reserveTransfer:commands.reserveTransfer,cancelTransfer:'SELECT * FROM npay_private.cancel_before_submission($1::uuid,$2::text)',postRefund:commands.postVerifiedRefund
};
const sandbox=sandboxRuntime();
export async function execute(client:PoolClient,action:string,access:string,id:string|undefined,body:any,key:string,page:Page){
  const {rows:[s]}=await client.query<Scope>("SELECT npay_private.principal_id() AS actor,current_setting('npay.organization') AS org,nullif(current_setting('npay.agent'),'') AS agent");
  if((access==='agent'&&!s.agent)||(['staff','checker','maker','maker/checker'].includes(access)&&s.agent))throw new ApiFault(403,'FORBIDDEN','Access denied.');
  if(Object.hasOwn(postingCommands,action)){
    const {rows:[row]}=await client.query(postingCommands[action],[id,scopedKey(s,action,key)]);
    return {id,journalId:row.journal_id,resultingBalance:minor(row.balance_minor)};
  }
  switch(action){
    case 'prepareSandbox':{
      const profile=sandbox?.profiles[body.route];
      if(!sandbox?.canSign||!profile)throw new ApiFault(409,'SANDBOX_ROUTE_UNCONFIGURED','Configure this wallet route for the sandbox merchant.');
      if(body.maxFundingDebit.currency!==profile.route.fundingCurrency)throw invalid();
      const proposed=intentId(s,action,key);
      await client.query('SELECT npay_private.prepare_sandbox_instruction($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)',
        [proposed,body.beneficiaryId,body.route,body.sendAmount.amountMinor,body.registrationNo,body.contactId,sandbox.memberId,
          profile.route.approvalRef,profile.digest,profile.route.clearingNetworkName,body.maxFundingDebit.currency,body.maxFundingDebit.amountMinor,body.expiresAt,body.sandboxPaymentRef,body.servingAgentId??null]);
      return {id:proposed};
    }
    case 'approveSandbox':
      await client.query('SELECT npay_private.approve_sandbox_instruction($1,$2,$3,$4)',[id,body.termsDigest,body.sandboxPaymentRef,scopedKey(s,action,key)]);
      return {id};
    case 'submitSandbox':
      await client.query('SELECT npay_private.submit_sandbox_transfer($1,$2,$3,$4)',[body.sandboxInstructionId,body.termsDigest,body.sandboxConsentRef,scopedKey(s,action,key)]);
      return {id:body.sandboxInstructionId};
    case 'cancelSandbox':
    case 'recheckSandbox':
      await client.query('SELECT npay_private.manage_sandbox_transfer($1,$2,$3)',[id,action==='cancelSandbox'?'CANCEL':'RECHECK',scopedKey(s,action,key)]);
      return {id};
    case 'sandboxTransfer':{
      const {rows:[r]}=await client.query('SELECT * FROM npay_private.read_sandbox_transfer($1)',[id]);
      if(!r)throw unavailable();
      return {id:r.id,environment:'sandbox',status:r.status,termsDigest:r.terms_digest,route:r.route,beneficiaryId:r.beneficiary_id,
        beneficiaryVersion:r.beneficiary_version,registrationNo:r.registration_no,contactId:r.contact_id,approvalRef:r.approval_ref,network:r.network,
        sendAmount:minor(r.send_minor),fee:minor(r.fee_minor),recipientAmount:asMoney(r.recipient_currency,r.receive_minor),
        maxFundingDebit:asMoney(r.currency,r.maximum_minor),expiresAt:r.expires_at.toISOString(),requestNo:r.request_no,providerStatus:r.provider_status,
        actualFunding:r.actual_funding_minor===null?null:asMoney(r.actual_funding_currency,r.actual_funding_minor),
        actualFee:r.actual_fee_minor===null?null:asMoney(r.actual_fee_currency,r.actual_fee_minor)};
    }
    case 'me':return {principalId:s.actor,agentId:s.agent};
    case 'wallet':{
      const {rows:[w]}=await client.query(`SELECT max(balance_minor) FILTER(WHERE code='AGENT_AVAILABLE') AS available,
        max(balance_minor) FILTER(WHERE code='AGENT_RESERVED') AS reserved,
        sum(version)::text AS revision,statement_timestamp() AS seen FROM npay.ledger_accounts
        WHERE agent_id=$1 AND book='CAPACITY' AND currency='AED'`,[s.agent]);
      if(w.available==null||w.reserved==null)throw unavailable();
      return {agentId:s.agent,available:minor(w.available),reserved:minor(w.reserved),ledgerVersion:w.revision,asOf:w.seen.toISOString()};
    }
    case 'requestTopup':{
      const request=intentId(s,action,key);
      await client.query('SELECT npay_private.request_topup($1::uuid,$2::npay.positive_minor)',[request,body.amount.amountMinor]);
      return {id:request};
    }
    case 'requestAllocation':{
      const intent=intentId(s,action,key);
      await client.query('SELECT npay_private.request_allocation($1::uuid,$2::uuid,$3::text,$4::npay.positive_minor,$5::uuid)',[intent,body.agentId,body.kind,body.amount.amountMinor,body.topupId??null]);
      return {id:intent};
    }
    case 'approveAllocation':{
      if(key!==approvalKey(s.org,id!,body.expectedVersion,body.agentId,body.kind,body.amount.amountMinor))throw new ApiFault(409,'IDEMPOTENCY_CONFLICT','Use the approval key for the reviewed amount, recipient and version.');
      // Always invoke the original command, including its live role check, before treating a state conflict as a replay.
      await client.query('SAVEPOINT approve_once');
      try{await client.query('SELECT npay_private.approve_allocation($1::uuid,$2::integer)',[id,body.expectedVersion]);}
      catch(error:any){
        if(error.code!=='23514')throw error;
        await client.query('ROLLBACK TO SAVEPOINT approve_once');
        const {rowCount}=await client.query(`SELECT id FROM npay.allocations WHERE id=$1 AND checker_id=$2
          AND ((status='APPROVED' AND version=$3::integer+1) OR (status='POSTED' AND version=$3::integer+2))`,[id,s.actor,body.expectedVersion]);
        if(!rowCount)throw error;
      }
      return {id,approvedVersion:body.expectedVersion+1};
    }
    case 'agentTopups':case 'treasuryTopups':return readView(client,'topups',page,undefined,!s.agent);
    case 'beneficiaries':case 'commissions':case 'notifications':return readView(client,action,page);
    case 'allocations':return readView(client,'allocations',page,undefined,true);
    case 'allocation':return readView(client,'allocations',page,id,true);
    case 'transfers':case 'transfer':return readView(client,'transfers',page,id);
    case 'receipt':{
      const {rows:[r]}=await client.query(`SELECT coalesce(r.id,h.id) AS id,r.id IS NOT NULL AS completed,t.id AS transfer_id,t.agent_id,
        coalesce(r.created_at,h.created_at) AS created_at,coalesce(r.amount_minor,q.receive_minor) AS amount_minor,coalesce(r.currency,q.target_currency) AS currency,
        q.send_minor,q.fee_minor,q.customer_id,q.beneficiary_id,
        CASE q.target_currency WHEN 'BDT' THEN 'BDT_BKASH' WHEN 'PHP' THEN 'PHP_GCASH' END AS route
        FROM npay.transfers t JOIN npay.reservations h ON h.transfer_id=t.id JOIN npay.quotes q ON q.id=t.quote_id
        LEFT JOIN npay.receipts r ON r.transfer_id=t.id WHERE t.id=$1`,[id]);
      if(!r)throw unavailable();
      return {id:r.id,reference:r.transfer_id,agentId:r.agent_id,kind:r.completed?'COMPLETED_RECEIPT':'RESERVATION_ACKNOWLEDGEMENT',status:r.completed?'COMPLETED':'RESERVED',sender:'Sender …'+r.customer_id.slice(-4),recipient:'Recipient …'+r.beneficiary_id.slice(-4),route:r.route,sendAmount:minor(r.send_minor),feeAmount:minor(r.fee_minor),recipientAmount:asMoney(r.currency,r.amount_minor),issuedAt:r.created_at.toISOString()};
    }
    default:throw unavailable();
  }
}

