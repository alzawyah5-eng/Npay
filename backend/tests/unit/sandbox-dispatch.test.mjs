import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dispatchSandbox,sandboxRuntime} from '../../packages/provider-photonpay/dispatch.mjs';

function fixture(operation,armed=true){
  const job={operation,attempt_id:'attempt',request_no:'order-request',order_no:null,route_name:'BDT_BKASH',
    registration_no:'registration',contact_id:'123',receive_minor:'5000',receive_currency:'BDT',funding_currency:'USD',
    maximum_minor:'1000',approval_ref:'approval',expires_at:new Date(Date.now()+60000)};
  const snapshot={available:{currency:'USD',amountMinor:'1500'},providerTime:'2026-12-01 10:00:00',observedAt:new Date().toISOString()};
  const operations=[];let transaction=false;
  const db={transaction:async(actor,work)=>{
    assert.equal(actor,'worker');assert.equal(transaction,false);transaction=true;
    try{return await work({query:async(sql,args)=>{
      if(sql.includes('expire_sandbox'))return {rows:[]};
      if(sql.includes('claim_sandbox')){operations.push('claim');return {rows:[job]};}
      if(sql.includes('arm_sandbox')){
        assert.deepEqual(args,['attempt','USD','1500',snapshot.providerTime,snapshot.observedAt]);operations.push('arm');return {rows:[{armed}]};
      }
      assert.ok(sql.includes('record_sandbox'));operations.push(args);return {rows:[]};
    }});}finally{transaction=false;}
  }};
  const runtime={memberId:'101',canSign:true,profiles:{BDT_BKASH:{digest:'profile'}},client:{
    async submitReservedPayout(order,authorize){
      assert.equal(transaction,false);assert.equal(order.requestNo,job.request_no);assert.equal(order.receiveMinor,'5000');
      if(!await authorize(snapshot))throw Error('lease expired');
      assert.equal(transaction,false);operations.push('payout');
      return {outcome:'ACCEPTED',requestNo:order.requestNo,payoutOrderNo:'provider-order'};
    },
    async lookupPayout({requestNo}){
      assert.equal(transaction,false);operations.push('lookup');assert.equal(requestNo,job.request_no);
      return {outcome:'OBSERVED',requestNo,payoutOrderNo:'provider-order',providerStatus:'Success',contactId:'123',clearingNetworkName:'network',
        funding:{currency:'USD',amountMinor:'800'},received:{currency:'BDT',amountMinor:'5000'},fee:{currency:'USD',amountMinor:'10'}};
    }
  }};
  return {db,runtime,operations};
}
test('worker commits claim and backing separately, sends once, then records acceptance',async()=>{
  const {db,runtime,operations}=fixture('SUBMIT');
  assert.ok(await dispatchSandbox(db,'worker',runtime));assert.deepEqual(operations.slice(0,-1),['claim','arm','payout']);
  assert.deepEqual(operations.at(-1).slice(0,3),['attempt','ACCEPTED','provider-order']);
});
test('worker with expired lease cannot submit',async()=>{
  const {db,runtime,operations}=fixture('SUBMIT',false);
  await dispatchSandbox(db,'worker',runtime);
  assert.deepEqual(operations.slice(0,-1),['claim','arm']);assert.equal(operations.at(-1)[1],'UNKNOWN');
});
test('worker recovers by query with no route and records exact provider amounts',async()=>{
  const {db,runtime,operations}=fixture('QUERY');
  runtime.profiles={};runtime.canSign=false;
  await dispatchSandbox(db,'worker',runtime);
  assert.deepEqual(operations,['claim','lookup',['attempt','OBSERVED','provider-order','Success','123','network','USD','800','BDT','5000','USD','10']]);
});
test('sandbox dispatch is unavailable in production or a disposable environment',()=>{
  assert.equal(sandboxRuntime({PHOTONPAY_ENV:'production'}),null);
  assert.equal(sandboxRuntime({PHOTONPAY_ENV:'sandbox',NPAY_DISPOSABLE_DATABASE:'unavailable'}),null);
});
