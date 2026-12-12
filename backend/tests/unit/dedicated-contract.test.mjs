import test from 'node:test';
import assert from 'node:assert/strict';
import {Persistence} from '../../database/persistence.mjs';
import {endpoints,conforms,resolveRoute} from '../../packages/contracts/dedicated.mjs';

test('canonical financial request rejects numeric amounts, unsupported currency, excessive amounts and extra authority fields',()=>{
  const {endpoint}=resolveRoute('POST','/v1/agent/top-up-requests');
  for(const amount of [{currency:'AED',amountMinor:'01'},{currency:'AED',amountMinor:100},{currency:'AED',amountMinor:'0'},{currency:'AED',amountMinor:'1000000000000'},{currency:'USD',amountMinor:'10'}]){
    assert.equal(conforms(endpoint.body,{amount}),false);
  }
  assert(conforms(endpoint.body,{amount:{currency:'AED',amountMinor:'999999999999'}}));
  assert.equal(conforms(endpoint.body,{amount:{currency:'AED',amountMinor:'10'},actor:'agent'}),false);
});
test('emitted money has exact BIGINT bounds and response schemas reject unexpected fields',()=>{
  const {endpoint}=resolveRoute('POST','/v1/transfers/123/reserve');
  const id='11111111-2222-4333-8444-555555555555';
  const result={id,journalId:id,resultingBalance:{currency:'AED',amountMinor:'9223372036854775807'}};
  assert(conforms(endpoint.response,result));
  assert(!conforms(endpoint.response,{...result,providerRef:id}));
  assert(!conforms(endpoint.response,{...result,resultingBalance:{currency:'AED',amountMinor:'9223372036854775808'}}));
  assert(!conforms(endpoint.response,{...result,resultingBalance:{currency:'AED',amountMinor:'-9223372036854775809'}}));
  assert.equal(new Set(endpoints.map(x=>x.method+' '+x.path)).size,endpoints.length);
});
test('serialization retries start fresh transactions, ambiguous commit failures discard broken connections',async()=>{
  const traces=[],released=[];
  function fixture(failure,rollbackFails){
    let first=true;
    return {connect:async()=>{
      const trace=[];traces.push(trace);
      return {query:async sql=>{
        trace.push(sql);
        if(sql==='COMMIT'&&first){first=false;throw Object.assign(new Error('commit'),{code:failure});}
        if(sql==='ROLLBACK'&&rollbackFails)throw new Error('socket closed');
      },release:discard=>released.push(discard)};
    }};
  }
  const work=c=>c.query('local operation');
  await Persistence.prototype.withConnection.call({pool:fixture('40001',false)},work);
  assert.deepEqual(traces,[
    ['BEGIN',"SELECT set_config('npay.nonprod_phone_transfer_bypass',$1,true)",'local operation','COMMIT','ROLLBACK'],
    ['BEGIN',"SELECT set_config('npay.nonprod_phone_transfer_bypass',$1,true)",'local operation','COMMIT']
  ]);
  assert.deepEqual(released,[false,false]);
  await assert.rejects(Persistence.prototype.withConnection.call({pool:fixture('08006',true)},work),{code:'08006'});
  assert.equal(traces.length,3);assert.equal(released.at(-1),true);
});

