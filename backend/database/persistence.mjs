import {rolePool} from './target.mjs';
import {ready} from './migrations.mjs';

export class Persistence {
  constructor(role,env=process.env){
    const {pool,settings}=rolePool(role,env);this.pool=pool;this.settings=settings;
    this.phoneBypass=env.NPAY_NONPROD_PHONE_TRANSFER_BYPASS==='true';
    if(this.phoneBypass&&(env.NPAY_ENV!=='local'||env.NPAY_PROVIDER_MODE!=='mock'||env.NPAY_ID_VERIFICATION_MODE!=='mock'||
      env.NPAY_LIVE_PAYOUTS_ENABLED!=='false'||env.NPAY_AGENT_CASH_COLLECTION_ENABLED!=='false'||
      env.FINXPLOR_PRODUCTION_ENABLED==='true'||env.PHOTONPAY_ENV==='production'))
      throw new Error('Unverified-phone transfer bypass requires the isolated local mock environment with live payouts disabled.');
  }
  async ready(){const client=await this.pool.connect();try{await ready(client,this.settings);}finally{client.release();}}
  async close(){await this.pool.end();}
  async transaction(principal,work){
    return this.withConnection(async client=>{
      await client.query('SELECT npay_private.bind_actor($1::uuid)',[principal]);
      return work(client);
    });
  }
  async authenticated(tokenDigest,work,allowLocalOperator=false){
    return this.withConnection(async client=>{
      const {rows:[session]}=await client.query(`SELECT coalesce(npay_private.session_principal($1),
        CASE WHEN $2 THEN npay_private.local_operator_principal($1) END) AS id`,[tokenDigest,allowLocalOperator]);
      if(!session?.id)throw Object.assign(new Error('Invalid session'),{code:'NP401'});
      await client.query('SELECT npay_private.bind_actor($1::uuid)',[session.id]);
      return work(client);
    });
  }
  async withConnection(work){
    for(let attempt=0;;attempt++){
      const client=await this.pool.connect();
      let discard=false;
      try{
        await client.query('BEGIN');
        await client.query("SELECT set_config('npay.nonprod_phone_transfer_bypass',$1,true)",[this.phoneBypass?'true':'false']);
        const result=await work(client);
        await client.query('COMMIT');return result;
      }catch(error){
        try{await client.query('ROLLBACK');}catch{discard=true;}
        if(discard||!['40001','40P01'].includes(error.code)||attempt>=2)throw error;
      }finally{client.release(discard);}
      await new Promise(resolve=>setTimeout(resolve,20*2**attempt));
    }
  }
}
export const commands=Object.freeze({
  postAllocation:'SELECT * FROM npay_private.post_allocation($1::uuid,$2::text)',
  reserveTransfer:'SELECT * FROM npay_private.reserve_transfer($1::uuid,$2::text)',
  transitionTransfer:'SELECT npay_private.transition_transfer($1::uuid,$2::integer,$3::uuid) AS status',
  settleTransfer:'SELECT npay_private.settle_transfer($1::uuid,$2::uuid) AS journal_id',
  releaseReservation:'SELECT npay_private.release_reservation($1::uuid,$2::uuid) AS journal_id',
  postVerifiedRefund:'SELECT * FROM npay_private.post_verified_refund($1::uuid,$2::text)'
});
export async function executeCommand(db,actor,command,args){
  if(!Object.hasOwn(commands,command))throw new Error('Unknown financial command');
  return db.transaction(actor,async client=>(await client.query(commands[command],args)).rows[0]);
}
