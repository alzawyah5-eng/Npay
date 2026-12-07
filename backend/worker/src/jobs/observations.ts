import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import type {Persistence} from '../../../database/persistence.mjs';
import {conforms,fields} from '../../../packages/contracts/dedicated.mjs';
import {canonical} from '../../../packages/security/index.mjs';
export interface Observation {
  eventId:string; providerRef:string; outcome:'UNKNOWN'|'ACCEPTED'|'PAID'|'NO_DEBIT'|'RETURN_CLEARED'|'REFUND_CLEARED';
  currency:'AED'|'BDT'|'PHP'; amountMinor:string;
}
export function verifyCallback(raw:Buffer,timestamp:string,signature:string,key:string,now=Date.now()):Observation{
  if(raw.length>8192||!/^\d{10}$/.test(timestamp)||Math.abs(now/1000-Number(timestamp))>120||!/^v1=[0-9a-f]{64}$/.test(signature))throw new Error('DENIED');
  const mac=createHmac('sha256',Buffer.from(key,'hex')).update('npay.mock.v1.'+timestamp+'.').update(raw).digest();
  if(!timingSafeEqual(mac,Buffer.from(signature.slice(3),'hex')))throw new Error('DENIED');
  let value;
  try{value=JSON.parse(raw.toString('utf8'));}catch{throw new Error('INVALID');}
  if(!value||Object.keys(value).sort().join(',')!=='amountMinor,currency,eventId,outcome,providerRef'||
     typeof value.eventId!=='string'||!/^SYNTH-[a-zA-Z0-9._-]{1,96}$/.test(value.eventId)||!conforms(fields.uuid,value.providerRef)||
     !['UNKNOWN','ACCEPTED','PAID','NO_DEBIT','RETURN_CLEARED','REFUND_CLEARED'].includes(value.outcome)||
     !['AED','BDT','PHP'].includes(value.currency)||typeof value.amountMinor!=='string'||!/^(0|[1-9][0-9]{0,11})$/.test(value.amountMinor))throw new Error('INVALID');
  return value;
}
export async function record(db:Persistence,scope:string,event:Observation){
  return db.transaction(scope,async client=>{
    const visible=await client.query('SELECT id FROM npay.transfers WHERE provider_ref=$1',[event.providerRef]);
    if(!visible.rowCount)return null;
    const digest=createHash('sha256').update(canonical(event)).digest();
    const {rows:[row]}=await client.query('SELECT npay_private.record_observation($1,$2,$3,$4,$5,$6) AS id',
      [event.providerRef,event.eventId,event.outcome,event.currency,event.amountMinor,digest]);
    return row.id as string;
  });
}
export async function scopes(db:Persistence):Promise<string[]>{
  const {rows}=await db.pool.query('SELECT id FROM npay_private.worker_scopes() AS id LIMIT 101');
  if(rows.length>100)throw new Error('Worker scope limit exceeded');
  return rows.map(row=>row.id);
}
export async function drain(db:Persistence,scope:string,budget=16){
  for(let i=0;i<budget;i++){
    const id=await db.transaction(scope,async c=>(await c.query('SELECT npay_private.process_observation() AS id')).rows[0].id);
    if(!id)return;
  }
}

