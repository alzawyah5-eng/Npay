import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {accountPool} from '../../database/accounts.mjs';
import {AgentRequestsController,AdminWalletTransferDraftsController} from '../../dist/api/src/modules/agent-requests.controller.js';

// Exercise the controller SQL on PostgreSQL. Supply a fixture session and
// scoped ledger snapshot; keep all quote/rate rows inside the outer rollback.
const pool=accountPool(process.env), db=await pool.connect();
const prefix='wq_'+randomUUID().replaceAll('-','')+'_';
const agent=randomUUID(), admin=randomUUID(), id=randomUUID();
const rates='npay_app.'+prefix+'rates', quotes='npay_app.'+prefix+'quotes';
const token=randomBytes(32).toString('base64url');
const req={path:'/v1/mobile/agent-requests/wallet-quotes',get:key=>({
  Authorization:'Bearer '+token,'Idempotency-Key':id,Cookie:'npay_admin_session='+token
})[key],body:{customerId:randomUUID(),beneficiaryId:randomUUID(),revision:2,amountMinor:'10000'}};
let restricted=false;
async function query(sql,args){
  if(sql.includes('FROM npay_app.sessions'))return {rows:[args[1]==='admin'?{id:admin,role:'admin'}:{id:agent,role:'agent'}]};
  if(sql.includes('mobile_wallet_quote('))return {rows:[{item:{customerEligible:true,restricted,revision:2,route:'PHP_GCASH',quote:null}}]};
  const rewrite=sql.replaceAll('npay_app.agent_exchange_rates',rates).replaceAll('npay_app.synthetic_wallet_quotes',quotes)
    .replace('npay_private.dashboard_wallet_draft_agents($1)',`(SELECT '${agent}'::uuid AS account_id,'fixture' AS agent_code WHERE $1::uuid='${admin}'::uuid)`);
  return db.query(({BEGIN:'SAVEPOINT request',COMMIT:'RELEASE SAVEPOINT request',ROLLBACK:'ROLLBACK TO SAVEPOINT request'})[sql]??rewrite,args);
}
try {
  await db.query('BEGIN');
  await db.query('CREATE TABLE '+quotes+' (LIKE npay_app.synthetic_wallet_quotes INCLUDING ALL)');
  await db.query('CREATE TABLE '+rates+' (LIKE npay_app.agent_exchange_rates INCLUDING ALL)');
  await db.query(`INSERT INTO ${rates}(id,base_currency,currency,revision,source,rate,publisher_id,expires_at,request_digest)
    VALUES($1,'AED','PHP',1,'MANUAL',17.45,$2,now()+interval '1 hour',$3)`,[randomUUID(),admin,randomBytes(32)]);
  const fixture={query,connect:async()=>({query,release(){}})};
  const api=new AgentRequestsController(fixture);
  const first=await api.issue(req);
  assert.equal(first.quote.receiveMinor,'174500');
  assert.equal(first.quote.totalMinor,'10500');
  assert.equal(first.quote.synthetic,true);
  assert.equal((await api.issue(req)).quote.reference,first.quote.reference);
  const advance=stage=>api.simulate({...req,body:{stage}},id);
  await assert.rejects(advance('PAYMENT_SIMULATED'),/previous simulation step/);
  restricted=true;
  await assert.rejects(advance('CONSENT_SIMULATED'),/eligibility changed/);
  restricted=false;
  for(const stage of ['CONSENT_SIMULATED','CONSENT_SIMULATED','PAYMENT_SIMULATED','SIMULATION_COMPLETE']){
    assert.equal((await advance(stage)).quote.stage,stage);
  }
  const dashboard=new AdminWalletTransferDraftsController(fixture);
  const result=await dashboard.list({...req,path:'/v1/admin/wallet-transfer-drafts'});
  assert.equal(result.items.find(r=>r.id===id).status,'Synthetic · SIMULATION_COMPLETE');
  assert.equal((await db.query('SELECT count(*) FROM '+quotes)).rows[0].count,'1');
  const expiredId=randomUUID();
  const retryRequest={...req,get:key=>key==='Idempotency-Key'?expiredId:req.get(key)};
  await api.issue(retryRequest);
  await db.query('UPDATE '+quotes+" SET expires_at=now()-interval '1 minute' WHERE id=$1",[expiredId]);
  await assert.rejects(api.simulate({...req,body:{stage:'CONSENT_SIMULATED'}},expiredId),/expired/);
  await db.query('DELETE FROM '+rates);
  await assert.rejects(api.issue({...req,get:key=>key==='Idempotency-Key'?randomUUID():req.get(key)}),/current published AED rate/);
  console.log('PASS GCash quote, amount, fee, retries, eligibility, ordered simulation and admin status');
} finally {
  await db.query('ROLLBACK');db.release();await pool.end();
}
