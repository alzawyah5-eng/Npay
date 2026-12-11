import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {start} from '../../dist/api/src/account-main.js';

// Verify the new build on an ephemeral loopback port; all successful workspace requests are reads.
const app=await start(0);
const url=(await app.getUrl())+'/v1/admin/';
let cookie;
const headers={Origin:'http://127.0.0.1:3000','Content-Type':'application/json'};
const call=(path,options={})=>fetch(url+path,{...options,redirect:'error',headers:{...headers,...(cookie?{Cookie:cookie}:{}),...options.headers}});
try{
  assert.equal((await call('workspace/wallets')).status,401);
  assert.equal((await call('workspace/topups/'+randomUUID()+'/evidence')).status,401);
  const login=await call('login',{method:'POST',body:JSON.stringify({email:process.env.NPAY_ADMIN_EMAIL,password:process.env.NPAY_ADMIN_PASSWORD})});
  assert.equal(login.status,200);cookie=login.headers.getSetCookie()[0].split(';')[0];
  for(const section of ['wallets','topups','customers','kyc']){
    const resp=await call('workspace/'+section);assert.equal(resp.status,200);
    const data=await resp.json();assert.ok(Array.isArray(data.items)&&typeof data.organization==='string');
    if(section==='wallets'){
      const linked=new Map(data.mobileAgents.filter(a=>a.walletAgentId).map(a=>[a.id,a.walletAgentId]));
      for(const row of data.items)assert.equal(linked.get(row.accountId),row.id);
      if(!data.nextCursor)assert.equal(data.items.length,linked.size);
      const allocationProbe=agentId=>call('workspace/wallets/'+agentId+'/allocations/'+randomUUID(),{
        method:'POST',body:JSON.stringify({action:'ALLOCATE',amountMinor:'1',operatorToken:'unrecognized-operator-proof'}),
      });
      assert.equal((await allocationProbe(randomUUID())).status,404);
      if(data.items.length)assert.equal((await allocationProbe(data.items[0].id)).status,403);
    }
    if(section==='topups'){
      assert.ok(Array.isArray(data.recoveryRequests),'Recovery request register must be an independent API collection.');
      for(const recovery of data.recoveryRequests){
        assert.equal(recovery.kind,'RECOVER');
        assert.match(recovery.amountMinor,/^[1-9][0-9]*$/);
        assert.ok(['REQUESTED','APPROVED','POSTED','REJECTED'].includes(recovery.status));
      }
      console.log('PASS dedicated recovery request register ('+data.recoveryRequests.length+' records)');
    }
    if(section==='wallets'&&data.items.length){
      const activity=await call('workspace/wallets/'+data.items[0].id+'/activity');
      assert.equal(activity.status,200);const history=await activity.json();assert.ok(Array.isArray(history.allocations)&&Array.isArray(history.reservations));
    }
    if(section==='kyc'||section==='customers')for(const row of data.items){
      assert.ok(row.uinSuffix.length<=8);assert.ok(!('uin' in row||'encrypted_profile' in row||'ciphertext' in row));
    }
    if(section==='topups')for(const row of data.items){
      assert.ok(Array.isArray(row.availableActions));
      if(row.availableActions.includes('post'))assert.ok(row.allocationId && row.allocationStatus==='APPROVED' && !row.journalId);
      if(row.mobile && !row.walletAgentId)assert.ok(!row.availableActions.includes('prepare'));
      if(row.status==='POSTED'||row.status==='REJECTED')assert.deepEqual(row.availableActions,[]);
      if (!row.mobile) {
        const response=await call('workspace/topups/'+row.id+'/evidence');assert.equal(response.status,200);
        const evidence=await response.json();assert.equal(evidence.requestId,row.id);assert.equal(evidence.version,row.version);
        assert.equal(evidence.currency,'AED');assert.ok(Array.isArray(evidence.recentFunding));
        if(evidence.snapshot)assert.match(evidence.snapshot.sha256,/^[0-9a-f]{64}$/);
      }
    }
    console.log('PASS scoped '+section+' ('+data.items.length+' records on first page)');
  }
  const path='workspace/kyc/'+randomUUID()+'/decision';
  const body=JSON.stringify({decision:'APPROVED',version:1,reason:'Negative test',operatorToken:'unrecognized-operator-proof'});
  assert.equal((await call(path,{method:'POST',body,headers:{Origin:'http://example.invalid'}})).status,403);
  assert.equal((await call(path,{method:'POST',body})).status,403);
  assert.equal((await call('workspace/kyc?cursor=invalid')).status,400);
  const funding='workspace/topups/'+randomUUID();
  assert.equal((await call(funding+'/evidence')).status,404);
  for(const [action,payload,expected] of [
    ['reject',{version:1,reason:' '},400],['approve',{version:1,reason:'unexpected'},400],
    ['post',{version:1},403],['post',{version:1,operatorToken:'unrecognized-operator-proof'},400],
    ['prepare',{version:2147483648},400],['force-post',{version:1},400],
  ])assert.equal((await call(funding+'/'+action,{method:'POST',body:JSON.stringify(payload)})).status,expected);
  console.log('PASS top-up action metadata, rejection reason, operator proof, command and version checks.');
  console.log('PASS unauthenticated, foreign-origin, unrecognized-operator and invalid-cursor checks.');
}finally{
  try{if(cookie)assert.equal((await call('logout',{method:'POST',body:'{}'})).status,200);}finally{await app.close();}
}
