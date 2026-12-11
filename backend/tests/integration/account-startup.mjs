import assert from 'node:assert/strict';
import {test} from 'node:test';
import {start} from '../../dist/api/src/account-main.js';

test('cold start against npay_local and authenticate a new master-admin session',async()=>{
  const app=await start(0);
  try{
    const base=(await app.getUrl())+'/v1';
    const request=(path,options={})=>fetch(base+path,{...options,redirect:'error',signal:AbortSignal.timeout(10000)});
    const health=await request('/health');
    assert.equal(health.status,200);
    assert.equal((await health.json()).application,'npay-accounts');
    for(const origin of ['http://localhost:4300','http://127.0.0.1:4300']){
      const preflight=await request('/mobile/login',{method:'OPTIONS',headers:{Origin:origin,
        'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type,authorization,idempotency-key'}});
      assert.equal(preflight.status,204);
      assert.equal(preflight.headers.get('access-control-allow-origin'),origin);
      assert.match(preflight.headers.get('access-control-allow-headers'),/Authorization/i);
    }
    const blocked=await request('/health',{headers:{Origin:'https://untrusted.example'}});
    assert.equal(blocked.headers.get('access-control-allow-origin'),null);
    assert.equal((await request('/admin/me')).status,401);
    const login=await request('/admin/login',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({email:process.env.NPAY_ADMIN_EMAIL,password:process.env.NPAY_ADMIN_PASSWORD})});
    assert.equal(login.status,200);
    const cookie=login.headers.getSetCookie().find(c=>c.startsWith('npay_admin_session='))?.split(';')[0];
    assert.ok(cookie,'Expected an admin session cookie');
    const headers={Cookie:cookie};
    try{
      const me=await request('/admin/me',{headers});
      assert.equal(me.status,200);
      assert.equal((await me.json()).role,'admin');
      const monitoring=await request('/admin/finxplor/drafts/monitoring',{headers});
      assert.equal(monitoring.status,200);
      assert.equal((await monitoring.json()).executionEnabled,false);
    }finally{
      assert.equal((await request('/admin/logout',{method:'POST',headers})).status,200);
    }
    assert.equal((await request('/admin/me',{headers})).status,401);
  }finally{await app.close();}
});
