import assert from 'node:assert/strict';
import test from 'node:test';
import 'reflect-metadata';
import {Module} from '@nestjs/common';
import {NestFactory} from '@nestjs/core';
import {PayoutVerificationController} from '../../dist/api/src/modules/accounts.controller.js';
import {registerNotificationHandler} from '../../packages/provider-photonpay/notification-handler.mjs';
import {generateKeyPairSync,randomBytes,randomUUID,sign} from 'node:crypto';
import {accountPool,digest} from '../../database/accounts.mjs';
import {trackExistingOrder,pollDueOrder,administratorAlerts,recordNotificationHint} from '../../packages/provider-photonpay/reconciliation.mjs';

test('retained npay_local verification rehearsal',async t=>{
  process.loadEnvFile(new URL('../../.env',import.meta.url));
  const pool=accountPool(process.env);
  const conn=await pool.connect();
  const trans={connect:async()=>({release(){},query(sql,args){
    const savepoints={BEGIN:'SAVEPOINT track',COMMIT:'RELEASE SAVEPOINT track',ROLLBACK:'ROLLBACK TO SAVEPOINT track'};
    return conn.query(savepoints[sql]??sql,args);
  }})};
  const fixture= randomUUID(), secret=randomBytes(32);
  const policy={name:'PHP_GCASH',fundingCurrency:'USD',receive:'PHP',country:'PH',
    clearingNetworkName:'fixture-only',feeBorneType:'OUR',usePobo:'N',paymentPurpose:'other_payout'};
  const settings={config:{environment:'production',memberId:'101',termsDigest:'a'.repeat(64),routes:{PHP_GCASH:policy}},report:{balanceCredentialsConfigured:true,termsFilePresent:true}};
  const input={route:'PHP_GCASH',requestNo:fixture,payoutOrderNo:'test-'+fixture,contactId:'123',walletAccountId:'fixture-only',
    funding:{currency:'USD',amountMinor:'100'},received:{currency:'PHP',amountMinor:'6200'},fee:{currency:'USD',amountMinor:'1'}};
  let id;
  try {
    await conn.query('BEGIN');
    const {rows:[target]}=await conn.query("SELECT current_database() AS db,current_user AS role");
    assert.deepEqual(target,{db:'npay_local',role:'npay_accounts'});
    const {rows:[admin]}=await conn.query("SELECT id FROM npay_app.accounts WHERE role='admin'");
    await t.test('HTTP sessions protect the verification API and disabled webhooks cannot enqueue a replay',async()=>{
      const token=randomBytes(32).toString('base64url');
      await conn.query("INSERT INTO npay_app.sessions(token_digest,account_id,channel,expires_at) VALUES($1,$2,'admin',now()+interval '5 minutes')",
        [digest(token),admin.id]);
      class TestModule {}
      Module({controllers:[PayoutVerificationController],providers:[{provide:'NPAY_ACCOUNT_POOL',useValue:conn}]})(TestModule);
      const app=await NestFactory.create(TestModule,{logger:false,abortOnError:false});
      try {
        registerNotificationHandler(app.getHttpAdapter().getInstance(),conn,{...process.env,PHOTONPAY_PRODUCTION_WEBHOOK_HINTS_ENABLED:'false'});
        await app.listen(0,'127.0.0.1');
        const base=await app.getUrl()+'/v1/';
        const get=(p,headers)=>fetch(base+p,{headers,signal:AbortSignal.timeout(15000)});
        const path='admin/payout-verification/alerts',cookie={Cookie:'npay_admin_session='+token};
        assert.equal((await get(path)).status,401);
        assert.equal((await get(path,cookie)).status,200);
        assert.equal((await get(path,{...cookie,Origin:'https://fixture.invalid'})).status,403);
        assert.equal((await get('mobile/payout-verification/alerts',cookie)).status,403);
        assert.equal((await fetch(base+'admin/payout-verification',{method:'POST'})).status,401);
        for(let i=0;i<2;i++)assert.equal((await fetch(base+'webhooks/photonpay',{method:'POST',
          headers:{'Content-Type':'application/json'},body:'{}'})).status,404);
      } finally {await app.close();}
    });
    await t.test('the observation role cannot write financial journals or invoke legacy posting commands',async()=>{
      const tables=await conn.query(`SELECT count(*)::int AS writable FROM pg_class c JOIN pg_namespace n ON c.relnamespace=n.oid
        WHERE n.nspname='npay' AND c.relname IN ('journals','entries','ledger_accounts')
          AND has_schema_privilege(n.oid,'USAGE') AND has_table_privilege(c.oid,'INSERT,UPDATE,DELETE,TRUNCATE')`);
      const commands=await conn.query(`SELECT count(*)::int AS executable FROM pg_proc p JOIN pg_namespace n ON p.pronamespace=n.oid
        WHERE n.nspname='npay_private' AND p.proname IN ('post_allocation','reserve_transfer','settle_transfer','release_reservation','post_verified_refund')
          AND has_schema_privilege(n.oid,'USAGE') AND has_function_privilege(p.oid,'EXECUTE')`);
      assert.equal(tables.rows[0].writable,0);assert.equal(commands.rows[0].executable,0);
    });
    await t.test('strict admin role, idempotent enrollment, immutable recipient and amounts',async()=>{
      await assert.rejects(trackExistingOrder(trans,settings,randomUUID(),input,secret),{code:'ACCESS_DENIED'});
      ({id}=await trackExistingOrder(trans,settings,admin.id,input,secret));
      assert.equal((await trackExistingOrder(trans,settings,admin.id,input,secret)).id,id);
      for(const change of [{walletAccountId:'other'},{fee:{...input.fee,amountMinor:'2'}},{requestNo:randomUUID()}]){
        await assert.rejects(trackExistingOrder(trans,settings,admin.id,{...input,...change},secret),{code:'ORDER_REFERENCE_CONFLICT'});
      }
    });
    await t.test('invalid signatures and foreign notifications are denied; repetitions can enqueue only one hint and zero outcomes',async()=>{
      const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
      const config={environment:'production',memberId:'101',publicKey};
      const event={memberId:'101',requestNo:input.requestNo,payoutOrderNo:input.payoutOrderNo};
      const raw=Buffer.from(JSON.stringify(event));
      const signed=body=>({'X-PD-NOTIFICATION-CATAGORY':'Payout','X-PD-NOTIFICATION-TYPE':'order',
        'X-PD-SIGN':sign('RSA-MD5',body,privateKey).toString('base64')});
      await assert.rejects(recordNotificationHint(conn,config,raw,{...signed(raw),'X-PD-SIGN':'AA=='}),{code:'INVALID_NOTIFICATION'});
      const other=Buffer.from(JSON.stringify({...event,memberId:'102'}));
      await assert.rejects(recordNotificationHint(conn,config,other,signed(other)),{code:'MEMBER_MISMATCH'});
      for(const body of [raw,raw,Buffer.from(JSON.stringify(event,null,2))])await recordNotificationHint(conn,config,body,signed(body));
      const counts=await conn.query(`SELECT (SELECT count(*)::int FROM npay_app.payout_notification_hints WHERE check_id=$1) AS hints,
        (SELECT count(*)::int FROM npay_app.payout_check_events WHERE check_id=$1) AS outcomes`,[id]);
      assert.deepEqual(counts.rows,[{hints:1,outcomes:0}]);
    });
    await t.test('timeout retains pending evidence, alerts admin and schedules retry exactly once',async()=>{
      const offline={async balance(){throw Error('fixture timeout');}};
      assert.equal(await pollDueOrder(conn,settings,offline,secret,id),true);
      assert.equal(await pollDueOrder(conn,settings,offline,secret,id),false);
      assert.ok((await administratorAlerts(conn)).alerts.some(a=>a.id===id&&a.reason==='PROVIDER_CHECK_FAILED'));
      const result=await conn.query('SELECT outcome FROM npay_app.payout_check_events WHERE check_id=$1',[id]);
      assert.deepEqual(result.rows,[{outcome:'PENDING'}]);
    });
    await t.test('expired lease recovers by polling, preserves immutable observation history and ignores stale replies',async()=>{
      await conn.query("UPDATE npay_app.payout_check_schedule SET next_at=now()-interval '1 hour',lease_id=gen_random_uuid() WHERE check_id=$1",[id]);
      const lookup={balance:async()=>({}),async lookupPayout(ref,hashAccount){
        return {outcome:'OBSERVED',...ref,memberId:'101',providerStatus:'Success',contactId:'123',
          walletDigest:hashAccount(input.walletAccountId),country:'PH',feeBorneType:'OUR',paymentPurpose:policy.paymentPurpose,usePobo:'N',
          clearingNetworkName:policy.clearingNetworkName,funding:input.funding,received:input.received,fee:input.fee};
      }};
      assert.equal(await pollDueOrder(conn,settings,lookup,secret,id),true);
      assert.equal(await pollDueOrder(conn,settings,lookup,secret,id),false);
      for(const table of ['payout_checks','payout_check_events']){
        await conn.query('SAVEPOINT immutable');
        await assert.rejects(conn.query('DELETE FROM npay_app.'+table+' WHERE '+(table==='payout_checks'?'id':'check_id')+'=$1',[id]),{code:'P0001'});
        await conn.query('ROLLBACK TO SAVEPOINT immutable');
      }
      await conn.query("UPDATE npay_app.payout_check_schedule SET next_at=now()-interval '1 hour' WHERE check_id=$1",[id]);
      await pollDueOrder(conn,settings,{...lookup,async balance(){
        await conn.query('UPDATE npay_app.payout_check_schedule SET lease_id=gen_random_uuid() WHERE check_id=$1',[id]);
      }},secret,id);
      const {rows}=await conn.query('SELECT outcome FROM npay_app.payout_check_events WHERE check_id=$1 ORDER BY id',[id]);
      assert.deepEqual(rows,[{outcome:'PENDING'},{outcome:'VERIFIED'}]);
    });
  }finally{await conn.query('ROLLBACK');conn.release();await pool.end();}
});
