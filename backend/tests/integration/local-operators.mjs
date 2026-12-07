import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {rolePool,checkIdentity} from '../../database/target.mjs';
import {verifyContainer} from '../../scripts/local/dedicated-container.mjs';
import {operatorKey} from '../../scripts/local/operator-keystore.mjs';
import {startOperatorServer} from '../../scripts/local/operator-server.mjs';
import {hash,opaque} from '../../packages/security/local-passkeys.mjs';

process.loadEnvFile(new URL('../../.env',import.meta.url));
if(process.env.NPAY_DISPOSABLE_DATABASE)throw Error('npay_local is required.');
verifyContainer();
const {pool,settings}=rolePool('migrator'),runtime=rolePool('api');
const key=await operatorKey(),c=await pool.connect();
let browser,server;
const created=[];
try{
  await checkIdentity(c,settings);
  const a=await runtime.pool.connect();
  try{
    await checkIdentity(a,runtime.settings);
    await assert.rejects(a.query('SELECT * FROM npay_private.local_operator_keys'),{code:'42501'});
    await assert.rejects(a.query('SELECT * FROM npay_private.local_passkey_lookup($1,$2)',[Buffer.alloc(32),'unknown']),{code:'42501'});
  }finally{a.release();}
  console.log('PASS runtime login denies credential-table reads and an untrusted issuer');
  await c.query('BEGIN');await c.query('SET LOCAL ROLE npay_owner');
  await c.query("SET LOCAL idle_in_transaction_session_timeout='180s'");
  const {rows:[agent]}=await c.query("SELECT id,organization_id FROM npay.agents WHERE status='ACTIVE' ORDER BY id LIMIT 1");
  assert.ok(agent,'One existing active agent is needed for rollback-only verification.');
  let diagnostic;
  server=await startOperatorServer(c,key,0,error=>{
    diagnostic=[error.code,error.constraint,error.stack?.split('\n').find(s=>s.trimStart().startsWith('at '))].filter(Boolean).join(' ');
  });
  browser=await chromium.launch({headless:true});
  const post=(path,body,origin=server.origin)=>fetch(server.origin+path,{method:'POST',
    headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await post('/login/options',{},'http://localhost:9999')).status,403);
  assert.equal((await post('/enroll/options',{invitation:opaque()})).status,401);
  console.log('PASS foreign origin and unknown invitation denied');
  for(const role of ['maker','checker','agent']){
    const principal=randomUUID(),handle=randomUUID(),invitation=opaque();created.push(principal);
    await c.query('INSERT INTO npay.principals(id,organization_id,subject,role,agent_id) VALUES($1,$2,$3,$4,$5)',
      [principal,agent.organization_id,'rollback-only-'+principal,role,role==='agent'?agent.id:null]);
    await c.query(`INSERT INTO npay_private.local_operator_keys(id,organization_id,principal_id,operator_name,enrolled_role,agent_id,invite_digest,invite_until)
      VALUES($1,$2,$3,$4,$5,$6,$7,clock_timestamp()+interval '10 minutes')`,
      [handle,agent.organization_id,principal,'Rehearsal '+role,role,role==='agent'?agent.id:null,hash(invitation)]);
    const context=await browser.newContext(),page=await context.newPage();
    try{
      const dev=await context.newCDPSession(page);
      await dev.send('WebAuthn.enable');
      await dev.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,
        hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
      await page.goto(server.origin+'/#invite='+invitation);
      let reply=page.waitForResponse(r=>r.url()===server.origin+'/enroll/finish');
      await page.getByRole('button',{name:'Enroll passkey'}).click();
      assert.equal((await reply).status(),200,diagnostic);
      assert.equal((await post('/enroll/options',{invitation})).status,401);
      assert.equal(new URL(page.url()).hash,'');
      reply=page.waitForResponse(r=>r.url()===server.origin+'/login/finish');
      await page.getByRole('button',{name:'Sign in with a passkey'}).click();
      const login=await reply;assert.equal(login.status(),200,diagnostic);
      const issued=await login.json();assert.equal(issued.role,role);
      assert.equal((await post('/login/finish',login.request().postDataJSON())).status,401);
      const digest=hash(issued.token);
      const lookup=async()=> (await c.query('SELECT npay_private.local_operator_principal($1) AS local,npay_private.session_principal($1) AS standard',[digest])).rows[0];
      assert.deepEqual(await lookup(),{local:principal,standard:null});
      assert.ok(Date.parse(issued.expiresAt)>Date.now());
      assert.ok(Date.parse(issued.expiresAt)<=Date.now()+1000+(role==='agent'?15:5)*60000);
      if(role==='maker'){
        await c.query('UPDATE npay.principals SET active=false WHERE id=$1',[principal]);assert.equal((await lookup()).local,null);
        await c.query('UPDATE npay.principals SET active=true WHERE id=$1',[principal]);
        await c.query("UPDATE npay_private.local_operator_sessions SET verified_at=verified_at-interval '1 hour',expires_at=expires_at-interval '1 hour' WHERE token_digest=$1",[digest]);
        assert.equal((await lookup()).local,null);
      }
      if(role==='checker'){
        await c.query('UPDATE npay_private.local_operator_keys SET revoked_at=clock_timestamp() WHERE id=$1',[handle]);assert.equal((await lookup()).local,null);
      }
      reply=page.waitForResponse(r=>r.url()===server.origin+'/logout');
      await page.getByRole('button',{name:'Sign out'}).click();assert.equal((await reply).status(),200);
      assert.equal((await lookup()).local,null);
      console.log('PASS '+role+' passkey enrollment, verified login, replay denial, role scope, lifetime and sign-out');
    }finally{await context.close();}
  }
}finally{
  if(server)await server.close();if(browser)await browser.close();
  try{await c.query('ROLLBACK');
    if(created.length){await c.query('BEGIN READ ONLY');await c.query('SET LOCAL ROLE npay_owner');
      assert.equal((await c.query('SELECT FROM npay_private.local_operator_sessions WHERE principal_id=ANY($1::uuid[])',[created])).rowCount,0);
      assert.equal((await c.query('SELECT FROM npay_private.local_operator_keys WHERE principal_id=ANY($1::uuid[])',[created])).rowCount,0);
      await c.query('ROLLBACK');}
  }finally{c.release();await Promise.all([pool.end(),runtime.pool.end()]);}
}
console.log('PASS local-only browser and PostgreSQL rehearsal rolled back');
