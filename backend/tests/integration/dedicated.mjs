import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {writeFile,mkdir} from 'node:fs/promises';
import pg from 'pg';
import {probeHttp} from '../../scripts/local/dedicated-smoke.mjs';
import {verifyContainer} from '../../scripts/local/dedicated-container.mjs';
import {createFresh,backup,restore,dropDisposable} from '../../scripts/local/dedicated-backup.mjs';
import {connectionSettings,databaseRoles,checkIdentity} from '../../database/target.mjs';
import {migrate,ready,pending,readPlan} from '../../database/migrations.mjs';
import {seed,id} from '../../database/seeds/dedicated.mjs';
import {Persistence} from '../../database/persistence.mjs';

if(!process.argv.includes('--disposable-test'))throw new Error('Pass --disposable-test to provision fresh isolated test databases');
verifyContainer();process.loadEnvFile(new URL('../../.env',import.meta.url));
const name='npay_test_'+randomUUID().replaceAll('-','').slice(0,16);
const created=new Set();
const trackCreated=name=>created.add(name);
const pools=[];
function connection(role,target=name){
  // Validate the dedicated private credential before deriving a test-only path.
  connectionSettings(role);
  const [key]=databaseRoles[role];const u=new URL(process.env[key]);u.pathname='/'+target;
  const settings=connectionSettings(role,{[key]:u.href},target),pool=new pg.Pool({...settings,max:4});
  pools.push(pool);return {pool,settings};
}
const migration=connection('migrator'),api=connection('api'),worker=connection('worker'),auditor=connection('auditor');
const results=[];
let recoveryResult;let benchmark;let restoredCounts;
async function check(label,fn){await fn();results.push(label);console.log('PASS',label);}
async function owned(fn,rollback=false,m=migration){
  const client=await m.pool.connect();
  try {await client.query('BEGIN');await client.query('SET LOCAL ROLE npay_owner');const r=await fn(client);await client.query(rollback?'ROLLBACK':'COMMIT');return r;}
  catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}
const context=(connection,actor,work)=>Persistence.prototype.transaction.call({pool:connection.pool,withConnection:Persistence.prototype.withConnection},id(actor),work);
const query=(role,actor,sql,args=[])=>context(role,actor,async c=>(await c.query(sql,args)).rows);
const alloc=(key='allocate-one')=>query(api,'checker','SELECT * FROM npay_private.post_allocation($1,$2)',[id('allocation'),key]);
const reserve=(route,key)=>query(api,'operator','SELECT * FROM npay_private.reserve_transfer($1,$2)',[id(route),key]);
const routes=['BDT_BKASH','PHP_GCASH'];
const org=id('org'),agent=id('A');
async function observation(route,label,outcome,amount,conn=migration){
  return owned(c=>c.query(`INSERT INTO npay.provider_evidence(id,organization_id,agent_id,transfer_id,provider_id,event_ref,outcome,currency,amount_minor,verified,actor_id,source,digest)
   VALUES($1,$2,$3,$4,$5,$6,$7,'AED',$8,true,$9,'LOCAL_MOCK',sha256(convert_to($6,'UTF8')))`,[id(label),org,agent,id(route),id('provider'),label,outcome,amount,id('worker')]),false,conn);
}
try{
  createFresh(name,trackCreated);
  console.log('Disposable rehearsal:',name);
  await check('runner rolls back failed migration and leaves history unregistered',async()=>{
    await owned(c=>c.query('CREATE SCHEMA npay_private'));
    try{
      await assert.rejects(migrate(migration.pool,migration.settings,true),{code:'42P06'});
      assert.equal((await migration.pool.query("SELECT to_regnamespace('npay_meta') AS m,to_regnamespace('npay') AS n")).rows[0].m,null);
      assert.equal((await migration.pool.query("SELECT to_regnamespace('npay') AS n")).rows[0].n,null);
    }finally{await owned(c=>c.query('DROP SCHEMA npay_private RESTRICT'));}
  });
  await check('two migration runners serialize; second independent run is a no-op',async()=>{
    const r=await Promise.all([migrate(migration.pool,migration.settings,true),migrate(migration.pool,migration.settings,true)]);
    assert.equal(r.filter(a=>!a.length).length,1);assert.equal((await migrate(migration.pool,migration.settings,true)).length,0);
  });
  await check('history checksum and order drift rejected',async()=>{const plan=await readPlan();assert.throws(()=>pending(plan,[{sequence:4,name:plan[0].filename,checksum:'wrong'}]));assert.throws(()=>pending(plan,[{sequence:5,name:plan[1].filename,checksum:plan[1].sha256}]));});
  await check('failing transactional DDL rolls back',async()=>{await assert.rejects(owned(async c=>{await c.query('CREATE TABLE npay.rollback_probe(i int)');await c.query('SELECT 1/0');}));assert.equal((await migration.pool.query("SELECT to_regclass('npay.rollback_probe') AS x")).rows[0].x,null);});
  await check('seed typed synthetic fixtures',()=>owned(seed));
  await check('real runtime roles deny schema and financial writes',async()=>{for(const db of [api,worker,auditor,connection('reconciler')]){await ready(db.pool,db.settings);for(const sql of ['CREATE TABLE npay.forbidden(i int)','DELETE FROM npay.entries','UPDATE npay.ledger_accounts SET balance_minor=0','TRUNCATE npay.journals'])await assert.rejects(db.pool.query(sql),{code:'42501'});}});
  await check('RLS agent/customer scope and pool isolation',async()=>{assert.equal((await query(api,'operator','SELECT id FROM npay.beneficiaries')).length,2);assert.equal((await query(api,'operator2','SELECT id FROM npay.beneficiaries')).length,0);assert.equal((await api.pool.query('SELECT id FROM npay.beneficiaries')).rowCount,0);await assert.rejects(query(api,'worker','SELECT 1'),{code:'42501'});});
  await check('restricted function grants, trusted paths, temp isolation and customer ownership',async()=>{
    await assert.rejects(api.pool.query('CREATE TEMP TABLE principals (id uuid)'),{code:'42501'});
    await assert.rejects(query(api,'operator','SELECT npay_private.claim_work()'),{code:'42501'});
    const conf=await migration.pool.query("SELECT count(*) FROM pg_proc WHERE pronamespace='npay_private'::regnamespace AND prosecdef AND (proconfig IS NULL OR NOT ('search_path=pg_catalog, pg_temp'=ANY(proconfig)))");
    assert.equal(conf.rows[0].count,'0');
    await assert.rejects(owned(c=>c.query('UPDATE npay.beneficiaries SET agent_id=$1 WHERE id=$2',[id('B'),id('ben'+routes[0])])),{code:'23503'});
    const masked=await query(auditor,'auditor','SELECT * FROM npay.masked_transfers');assert.equal(masked.length,2);assert.deepEqual(Object.keys(masked[0]).sort(),['agent_id','created_at','id','organization_id','status']);
    await assert.rejects(auditor.pool.query('SELECT encrypted_profile FROM npay.customers'),{code:'42501'});
  });
  await check('verified funding, issuance idempotency and duplicate allocation posting',async()=>{await query(api,'checker','SELECT * FROM npay_private.issue_capacity($1,$2)',[id('funding'),'issue-one']);await query(api,'checker','SELECT npay_private.post_settlement_opening($1,$2)',[id('funding'),id('openingStatement')]);const [a,b]=await Promise.all([alloc(),alloc()]);assert.deepEqual(a,b);assert.equal(a[0].balance_minor,'100000');await assert.rejects(alloc('other-key'));});
  await check('maker checker approval persists without issuing capacity and idempotency rejects changed subjects',async()=>{
    const request=id('new-intent');
    const args=[request,agent,'ALLOCATE','123',null];
    await query(api,'maker','SELECT npay_private.request_allocation($1,$2,$3,$4,$5)',args);
    await assert.rejects(query(api,'maker','SELECT npay_private.approve_allocation($1,1)',[request]),{code:'42501'});
    await query(api,'checker','SELECT npay_private.approve_allocation($1,1)',[request]);
    await assert.rejects(query(api,'checker','SELECT npay_private.post_allocation($1,$2)',[request,'allocate-one']),{code:'23505'});
    await assert.rejects(owned(c=>c.query('UPDATE npay.allocations SET amount_minor=1 WHERE id=$1',[request])),{code:'55000'});
    assert.equal((await query(api,'operator',"SELECT balance_minor FROM npay.ledger_accounts WHERE code='AGENT_AVAILABLE'"))[0].balance_minor,'100000');
  });
  await check('cross-currency and cross-book entries are rejected',async()=>{
    for(const [book,ccy] of [['SETTLEMENT','AED'],['CAPACITY','BDT']]){
      await assert.rejects(owned(async c=>{
        const {rows:[j]}=await c.query("INSERT INTO npay.journals(organization_id,book,event_ref,actor_id,subject_id) VALUES($1,'CAPACITY','invalid-test',$2,$3) RETURNING id",[org,id('maker'),id('funding')]);
        await c.query("INSERT INTO npay.entries(organization_id,journal_id,account_id,book,currency,signed_minor) VALUES($1,$2,$3,$4,$5,1)",[org,j.id,id('TREASURY_AVAILABLE'),book,ccy]);
      }),{code:'23503'});
    }
  });
  await check('self approval, overflow, negative and unbalanced journal denied',async()=>{
    await assert.rejects(owned(c=>c.query('UPDATE npay.allocations SET checker_id=maker_id WHERE id=$1',[id('recover')])));await assert.rejects(owned(c=>c.query("SELECT '9223372036854775808'::bigint")));
    await assert.rejects(owned(c=>c.query('UPDATE npay.ledger_accounts SET balance_minor=-1 WHERE id=$1',[id('TREASURY_AVAILABLE')])));
    await assert.rejects(owned(c=>c.query("INSERT INTO npay.journals(organization_id,book,event_ref,actor_id,subject_id) VALUES($1,'CAPACITY','unbalanced',$2,$3)",[org,id('maker'),id('funding')])),{code:'23514'});
    await assert.rejects(owned(c=>c.query('UPDATE npay.entries SET signed_minor=signed_minor')),{code:'55000'});
  });

  // Each invalid fixture is committed in the disposable database so a real API
  // session sees it. Restore the exact original field or row between scenarios.
  const cases=[
    ['KYC restricted','kyc_cases','kyc','status',"'RESTRICTED'"],
    ['front image missing','kyc_documents','front'],
    ['back image missing','kyc_documents','back'],
    ['payment missing','payment_evidence','pay'+routes[0]],
    ['consent missing','consents','consent'+routes[0]],
    ['quote expired','quotes','q'+routes[0],'expires_at',"now()-interval '1 minute'"],
    ['backing stale','balance_snapshots','snapshot','as_of',"now()-interval '1 hour'"]
  ];
  for(const [label,relation,fixture,column,replacement] of cases){
    await check('reserve refuses '+label,async()=>{
      const table='npay.'+relation, pk=id(fixture);
      const edit=async(c,sql,params)=>{
        if(relation!=='kyc_cases')await c.query('ALTER TABLE '+table+' DISABLE TRIGGER immutable');
        await c.query(sql,params);
        if(relation!=='kyc_cases')await c.query('ALTER TABLE '+table+' ENABLE TRIGGER immutable');
      };
      const saved=await owned(async c=>{
        const r=await c.query('SELECT row_to_json(t)::text AS original FROM '+table+' t WHERE id=$1',[pk]);
        assert.equal(r.rowCount,1);
        await edit(c,column?'UPDATE '+table+' SET '+column+'='+replacement+' WHERE id=$1':'DELETE FROM '+table+' WHERE id=$1',[pk]);
        return r.rows[0].original;
      });
      try{await assert.rejects(reserve(routes[0],'must-fail'),{code:'23514'});}
      finally{await owned(c=>edit(c,column?'UPDATE '+table+' SET '+column+'=r.'+column+' FROM json_populate_record(NULL::'+table+',$1) r WHERE '+table+'.id=r.id':'INSERT INTO '+table+' SELECT * FROM json_populate_record(NULL::'+table+',$1)',[saved]));}
    });
  }
  await check('agent denies raw KYC and compliance document read records one access event',async()=>{
    await assert.rejects(query(api,'operator',"SELECT * FROM npay_private.read_kyc_document($1,'KYC_REVIEW')",[id('front')]),{code:'42501'});
    assert.equal((await query(api,'compliance',"SELECT key_version FROM npay_private.read_kyc_document($1,'KYC_REVIEW')",[id('front')]))[0].key_version,1);
    assert.equal((await owned(c=>c.query('SELECT count(*) FROM npay.access_events'))).rows[0].count,'1');
  });
  await check('pre-submission cancellation restores capacity once and closes the untouched outbox',async()=>{
    const intentionalRollback=new Error('end reversible cancellation fixture');
    await assert.rejects(context(api,'operator',async c=>{
      await c.query('SELECT * FROM npay_private.reserve_transfer($1,$2)',[id(routes[0]),'reserve-cancel']);
      const cancel=()=>c.query('SELECT * FROM npay_private.cancel_before_submission($1,$2)',[id(routes[0]),'cancel-first']);
      const a=await cancel(),b=await cancel();assert.deepEqual(a.rows,b.rows);assert.equal(a.rows[0].balance_minor,'100000');
      assert.equal((await c.query('SELECT status FROM npay.transfers WHERE id=$1',[id(routes[0])])).rows[0].status,'CANCELLED');
      throw intentionalRollback;
    }),error=>error===intentionalRollback);
  });
  // Hold the first uncommitted reservation while separate API connections try
  // to spend and recover the same funds. Both must recheck after its commit.
  const r1=api.pool.connect();const held=await r1;
  let attempts;
  try{
    await held.query('BEGIN');await held.query('SELECT npay_private.bind_actor($1)',[id('operator')]);
    await held.query('SELECT * FROM npay_private.reserve_transfer($1,$2)',[id(routes[0]),'reserve-first']);
    const competing=Promise.allSettled([reserve(routes[1],'reserve-second'),query(api,'maker','SELECT * FROM npay_private.post_allocation($1,$2)',[id('recover'),'recover-request'])]);
    await held.query('SELECT pg_sleep(0.12)');await held.query('COMMIT');
    const [other,recovery]=await competing;attempts=[{status:'fulfilled'},other];recoveryResult=recovery;
  }finally{await held.query('ROLLBACK');held.release();}
  await check('two simultaneous transfers cannot overdraw the wallet',async()=>assert.equal(attempts.filter(r=>r.status==='fulfilled').length,1));
  const winner=routes[attempts.findIndex(r=>r.status==='fulfilled')],loser=routes.find(r=>r!==winner);
  await check('pending reservation blocks unused allocation recovery',async()=>{assert.equal(recoveryResult.status,'rejected');assert.equal(recoveryResult.reason.code,'23514');});
  async function snapshot(label,available,withHold){
    await owned(async c=>{
      await c.query("INSERT INTO npay.balance_snapshots(id,organization_id,provider_id,available_minor,as_of,settled_watermark,actor_id,source,digest) VALUES($1,$2,$3,$4,clock_timestamp(),0,$5,'SYNTH_STATEMENT',sha256(uuid_send($1)))",[id(label),org,id('provider'),available,id('reconciler')]);
      if(withHold)await c.query("INSERT INTO npay.snapshot_reservations(organization_id,actor_id,source,digest,snapshot_id,reservation_id,reflected_minor,provider_hold_ref) SELECT $1,$2,'SYNTH_STATEMENT',sha256(uuid_send($3)),$3,id,amount_minor,'SYNTH-HOLD' FROM npay.reservations WHERE transfer_id=$4",[org,id('reconciler'),id(label),id(winner)]);
    });
  }
  await check('provider-held amount counted once against its observation cutoff',async()=>{
    await snapshot('cutoff', '139500',true);
    await owned(c=>c.query('SELECT npay_private.fresh_snapshot($1)',[org]));
  });
  await check('outbox claim then expired lease only queries stable provider reference',async()=>{const first=await query(worker,'worker','SELECT * FROM npay_private.claim_work()');assert.equal(first[0].operation,'SUBMIT');await owned(c=>c.query("UPDATE npay.outbox SET lease_until=now()-interval '1 minute'"));const next=await query(worker,'worker','SELECT * FROM npay_private.claim_work()');assert.equal(next[0].operation,'QUERY');assert.equal(next[0].provider_ref,first[0].provider_ref);});
  await check('unknown keeps reserve and no-debit release occurs once',async()=>{await observation(winner,'unknown','UNKNOWN','0');await query(worker,'worker','SELECT npay_private.process_observation()');const t=await query(api,'operator','SELECT status FROM npay.transfers WHERE id=$1',[id(winner)]);assert.equal(t[0].status,'OUTCOME_UNKNOWN');
    const [result]=await owned(async c=>(await c.query('SELECT expected_version FROM npay.transition_results WHERE evidence_id=$1',[id('unknown')])).rows);
    assert.equal((await query(worker,'worker','SELECT npay_private.transition_transfer($1,$2,$3) AS state',[id(winner),result.expected_version,id('unknown')]))[0].state,'OUTCOME_UNKNOWN');
    await observation(winner,'nodebit','NO_DEBIT','0');const call=()=>query(worker,'worker','SELECT npay_private.release_reservation($1,$2) AS j',[id(winner),id('nodebit')]);assert.deepEqual(await call(),await call());});
  await check('confirmed settlement, late observation and duplicate settlement',async()=>{await snapshot('after-release','200000',false);await reserve(loser,'second-reserve');await query(worker,'worker','SELECT * FROM npay_private.claim_work()');await observation(loser,'paid','PAID','60500');const call=()=>query(worker,'worker','SELECT npay_private.settle_transfer($1,$2) AS j',[id(loser),id('paid')]);assert.deepEqual(await call(),await call());await observation(loser,'late','ACCEPTED','0');await query(worker,'worker','SELECT npay_private.process_observation()');assert.equal((await query(api,'operator','SELECT status FROM npay.transfers WHERE id=$1',[id(loser)]))[0].status,'COMPLETED');});
  await check('verified refund once and cumulative bounds',async()=>{for(const [label,amount] of [['refundA','40000'],['refundB','30000']]){
    await observation(loser,label,'REFUND_CLEARED',amount);
    await owned(c=>c.query("INSERT INTO npay.adjustments(id,organization_id,agent_id,transfer_id,evidence_id,amount_minor,kind,maker_id,checker_id) VALUES($1,$2,$3,$4,$5,$6,'REFUND',$7,$8)",[id('adj'+label),org,agent,id(loser),id(label),amount,id('maker'),id('checker')]));
    const call=()=>query(api,'checker','SELECT * FROM npay_private.post_verified_refund($1,$2)',[id('adj'+label),'post-'+label]);if(label==='refundA')assert.deepEqual(await call(),await call());else await assert.rejects(call());
  }});
  await check('duplicate provider notifications replay once and conflicts retain original',async()=>{
    const [{provider_ref}]=await query(worker,'worker','SELECT provider_ref FROM npay.transfers WHERE id=$1',[id(loser)]);
    const record=amount=>query(worker,'worker',"SELECT npay_private.record_observation($1,'duplicate-test','ACCEPTED','AED',$2,sha256(convert_to('synthetic','UTF8'))) AS id",[provider_ref,amount]);
    assert.deepEqual(await record('0'),await record('0'));await assert.rejects(record('1'),{code:'23505'});
    while((await query(worker,'worker','SELECT npay_private.process_observation() AS item'))[0].item){}
    assert.equal((await query(api,'operator','SELECT status FROM npay.transfers WHERE id=$1',[id(loser)]))[0].status,'REFUNDED');
  });
  await check('conflicting final provider observation persists, opens reconciliation and preserves financial history',async()=>{
    await observation(loser,'late-conflict','NO_DEBIT','0');
    await query(worker,'worker','SELECT npay_private.process_observation()');
    const reconciler=connection('reconciler');
    assert.equal((await query(reconciler,'reconciler','SELECT id FROM npay.reconciliation_items WHERE transfer_id=$1 AND resolved_at IS NULL',[id(loser)])).length,1);
    assert.equal((await query(api,'operator','SELECT status FROM npay.transfers WHERE id=$1',[id(loser)]))[0].status,'REFUNDED');
  });
  await check('same-currency actual cash and expense have separate evidence-linked settlement journals',async()=>{
    const p=await owned(c=>c.query("SELECT a.code,a.balance_minor FROM npay.ledger_accounts a WHERE a.book='SETTLEMENT' ORDER BY code"));
    assert.deepEqual(Object.fromEntries(p.rows.map(r=>[r.code,r.balance_minor])),{OPENING_EQUITY:'200000',PAYOUT_EXPENSE:'20500',PROVIDER_CASH:'179500'});
    assert.equal((await owned(c=>c.query('SELECT count(*) FROM npay.receipts'))).rows[0].count,'1');
  });
  await check('keyset history plan on 2000 synthetic transfers',async()=>{
    await owned(async c=>{
      await c.query(`WITH q AS (INSERT INTO npay.quotes(organization_id,agent_id,customer_id,case_id,beneficiary_id,beneficiary_version,policy_id,send_minor,fee_minor,total_minor,receive_minor,target_currency,expires_at)
       SELECT q.organization_id,q.agent_id,q.customer_id,q.case_id,q.beneficiary_id,q.beneficiary_version,q.policy_id,q.send_minor,q.fee_minor,q.total_minor,q.receive_minor,q.target_currency,q.expires_at FROM npay.quotes q CROSS JOIN generate_series(1,1000)
       RETURNING id,organization_id,agent_id) INSERT INTO npay.transfers(organization_id,agent_id,quote_id,created_by,status) SELECT organization_id,agent_id,id,$1,'DRAFT' FROM q`,[id('operator')]);
      await c.query('ANALYZE npay.transfers');
      const r=await c.query("EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) SELECT id,created_at FROM npay.transfers WHERE organization_id=$1 AND agent_id=$2 AND (created_at,id)<(clock_timestamp(),$3) ORDER BY created_at DESC,id DESC LIMIT 20",[org,agent,id('cursor')]);
      benchmark=r.rows[0]['QUERY PLAN'][0];assert.match(JSON.stringify(benchmark),/transfer_history/);
    },true);
  });
  await check('compiled HTTP adapter authenticates the synthetic agent and serializes exact wallet strings',async()=>{
    const token=randomBytes(32).toString('hex');
    await owned(c=>c.query("INSERT INTO npay.sessions(organization_id,principal_id,token_digest,mfa_at,expires_at) VALUES($1,$2,$3,now(),now()+interval '5 minutes')",[org,id('operator'),createHash('sha256').update(token).digest()]));
    const env={...process.env,NPAY_DISPOSABLE_DATABASE:name,NPAY_TEST_MODE:'explicit-disposable'};
    for(const [key] of Object.values(databaseRoles)){const u=new URL(env[key]);u.pathname='/'+name;env[key]=u.href;}
    await probeHttp(env,async base=>{
      const r=await fetch(base+'/agent/wallet',{headers:{Authorization:'Bearer '+token}});
      assert.equal(r.status,200);const wallet=await r.json();
      assert.equal(wallet.agentId,id('A'));assert.deepEqual(wallet.available,{currency:'AED',amountMinor:'79500'});
      assert.deepEqual(wallet.reserved,{currency:'AED',amountMinor:'0'});assert.match(wallet.ledgerVersion,/^[1-9][0-9]*$/);assert.ok(Date.parse(wallet.asOf));
    });
  });
  async function totals(db){return owned(async c=>(await c.query(`SELECT a.id,a.balance_minor,coalesce(sum(e.signed_minor),0)*CASE WHEN a.code IN ('CAPACITY_SOURCE','OPENING_EQUITY') THEN -1 ELSE 1 END AS rebuilt
    FROM npay.ledger_accounts a LEFT JOIN npay.entries e ON e.account_id=a.id GROUP BY a.id ORDER BY a.id`)).rows,false,db);}
  const balances=await totals(migration);await check('projections reconstruct exactly',async()=>balances.forEach(r=>assert.equal(r.balance_minor,r.rebuilt)));
  const out=await backup(name),restored=name+'_r';await restore(out,restored,trackCreated);
  const restoredDb=connection('migrator',restored);
  await check('encrypted pg_dump restore into a fresh database, grants, constraints, totals and executable command replay',async()=>{
    async function counts(db){
      return owned(async c=>{
        const tables=await c.query("SELECT oid::regclass::text AS object FROM pg_class WHERE relnamespace IN ('npay'::regnamespace,'npay_meta'::regnamespace,'npay_private'::regnamespace) AND relkind='r' ORDER BY 1");
        const out={};for(const {object} of tables.rows)out[object]=(await c.query('SELECT count(*) FROM '+object)).rows[0].count;
        return out;
      },false,db);
    }
    restoredCounts=await counts(restoredDb);assert.deepEqual(restoredCounts,await counts(migration));
    assert.deepEqual(await totals(restoredDb),balances);assert.equal((await migrate(restoredDb.pool,restoredDb.settings)).length,0);
    const restoredApi=connection('api',restored);await ready(restoredApi.pool,restoredApi.settings);await assert.rejects(restoredApi.pool.query('DELETE FROM npay.entries'),{code:'42501'});
    assert.deepEqual(await query(restoredApi,'checker','SELECT * FROM npay_private.post_allocation($1,$2)',[id('allocation'),'allocate-one']),await alloc());
    for(const db of [migration,restoredDb])assert.equal((await db.pool.query("SELECT count(*) FROM pg_constraint WHERE NOT convalidated AND connamespace='npay'::regnamespace")).rows[0].count,'0');
  });
  await mkdir('test-results',{recursive:true});await writeFile('test-results/dedicated-db.json',JSON.stringify({database:name,restored,results,restoredCounts,balances,benchmark},null,2));
  console.log(results.length+' checks passed; restored '+restored);
}finally{
  const closed=await Promise.allSettled(pools.map(p=>p.end()));
  if(closed.some(r=>r.status==='rejected')){
    console.error('Pool shutdown failed; retaining run databases:',[...created].join(', '));
    process.exitCode=1;
  }else{
    for(const database of [...created].reverse()){
      try{await dropDisposable(database);console.log('Cleaned disposable database:',database);}
      catch(error){console.error('Cleanup could not safely drop; retained:',database,error.message);process.exitCode=1;}
    }
  }
}
