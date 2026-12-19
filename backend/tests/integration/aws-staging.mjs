// Isolated local PostgreSQL 17. Use compiled API/worker and production Next build.
import {exerciseWorkflows} from './staging-workflows.mjs';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync,rmSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {createHash,randomBytes} from 'node:crypto';
import dns from 'node:dns';
import https from 'node:https';
import http from 'node:http';
import pg from 'pg';
import {generate} from '../../scripts/staging/generate.mjs';
import {bootstrapStaging} from '../../scripts/staging/database.mjs';
import {migrateStaging,seedStagingAdmin,assertStagingReady,pendingStagingMigrations} from '../../database/staging-migrations.mjs';
import {stagingPool,stagingSettings} from '../../database/staging.mjs';
import {ready} from '../../database/migrations.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url)), web=resolve(root,'../master-admin');
const temp=mkdtempSync(join(tmpdir(),'npay-stage-test-')), data=join(temp,'pg'), ca=join(temp,'ca.pem');
const host='npay-staging.test123.eu-north-1.rds.amazonaws.com', origin='https://localhost:18443';
const secret=generate(host,origin,'operator@example.invalid',ca,{
  accountSid:'AC'+randomBytes(16).toString('hex'),
  authToken:randomBytes(16).toString('hex'),
  from:'+15550000000',
}), password=randomBytes(32).toString('hex');
const localOnly={...process.env};
for(const k of Object.keys(localOnly))if(/^(NPAY_|N_PAY_|FINXPLOR_|PHOTONPAY_|PG|TWILIO_)/.test(k))delete localOnly[k];
const windows=process.platform==='win32';
const binary=process.env.PG17_BIN || (windows?join(root,'node_modules/@embedded-postgres/windows-x64/native/bin'):'/usr/lib/postgresql/17/bin');
const openssl=process.env.OPENSSL || (windows?'C:/Program Files/Git/usr/bin/openssl.exe':'openssl');
const run=(cmd,args)=>execFileSync(cmd,args,{cwd:temp,env:localOnly,stdio:'pipe',windowsHide:true,timeout:300000});
const pgctl=(...args)=>execFileSync(join(binary,windows?'pg_ctl.exe':'pg_ctl'),['-D',data,...args],{cwd:temp,env:localOnly,stdio:'ignore',windowsHide:true,timeout:80000});
const children=[],pools=[];let started=false,proxy,browser;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const lookup= `import dns from 'node:dns';const real=dns.lookup;dns.lookup=function(h,...args){return real.call(this,h===${JSON.stringify(host)}?'127.0.0.2':h,...args)};`;
const preload=join(temp,'dns.mjs');writeFileSync(preload,lookup);
const original=dns.lookup;dns.lookup=function(h,...args){return original.call(this,h===host?'127.0.0.2':h,...args)};
function pool(role,env){const p=stagingPool(stagingSettings(role,env));pools.push(p);return p;}
function service(args,cwd,env){
  const p=spawn(process.execPath,['--import',pathToFileURL(preload).href,...args],{cwd,env:{...localOnly,...env},windowsHide:true,stdio:['ignore','pipe','pipe']});
  children.push(p);
  p.stdout.resume();p.stderr.on('data',b=>process.stderr.write(b.toString().replace(/postgres(?:ql)?:\/\/\S+/g,'[database]')));
  return p;
}
async function waitFor(url,status){
  for(let i=0;i<180;i++){try{if((await fetch(url,{redirect:"manual"})).status===status)return;}catch{}await sleep(500);}
  throw Error('Service did not become ready: '+url);
}
try{
  writeFileSync(join(temp,'pw'),password,{mode:0o600});
  run(join(binary,windows?'initdb.exe':'initdb'),['-D',data,'-U','npay_provisioner','--pwfile',join(temp,'pw'),'--auth=scram-sha-256','--encoding=UTF8','--locale=C','--no-sync']);
  run(openssl,['req','-x509','-newkey','rsa:2048','-nodes','-days','2','-subj','/CN=Npay ephemeral CA','-keyout','ca.key','-out','ca.pem']);
  run(openssl,['req','-new','-newkey','rsa:2048','-nodes','-subj','/CN='+host,'-keyout','server.key','-out','server.csr']);
  writeFileSync(join(temp,'ext'),'subjectAltName=DNS:'+host+',DNS:localhost\nextendedKeyUsage=serverAuth\n');
  run(openssl,['x509','-req','-in','server.csr','-CA','ca.pem','-CAkey','ca.key','-CAcreateserial','-days','2','-extfile','ext','-out','server.pem']);
  const pgPath=p=>join(temp,p).replaceAll('\\','/').replaceAll("'","''");
  // The test connects over TCP/TLS. Avoid the system cluster's Unix socket directory on Linux CI.
  writeFileSync(join(data,'postgresql.conf'),"unix_socket_directories=''\nlisten_addresses='127.0.0.2'\nport=5432\nfsync=off\nssl=on\nssl_cert_file='"+pgPath('server.pem')+"'\nssl_key_file='"+pgPath('server.key')+"'\n");
  try { pgctl('-l',join(temp,'db.log'),'-w','start'); }
  catch(error) { console.error(readFileSync(join(temp,'db.log'),'utf8')); throw error; }
  started=true;
  const settings=stagingSettings('migrator',secret.migration);
  const admin=new pg.Client({...settings,user:'npay_provisioner',password,database:'postgres'});
  await admin.connect();try{await admin.query('CREATE DATABASE npay_staging');}finally{await admin.end();}
  await bootstrapStaging({...secret.bootstrap,NPAY_RDS_BOOTSTRAP_PASSWORD:password});
  const migrator=pool('migrator',secret.migration);
  const accounts=pool('accounts',secret.api);
  await assert.rejects(assertStagingReady(accounts),e=>e.code==='42P01'||e.code==='42501');
  const count=await migrateStaging(migrator);assert(count>0);assert.equal(await migrateStaging(migrator),0);
  assert.deepEqual(await pendingStagingMigrations(accounts),[]);
  // Simulate an older release without changing the migration ledger.
  const older={query:async sql=>({rows:(await accounts.query(sql)).rows.filter(
    row=>row.kind!=='accounts'||row.name<'034_')})};
  await assert.rejects(assertStagingReady(older),/Staging migrations pending: accounts\/034_delivery_simulations\.sql, accounts\/035_aed_delivery_pricing\.sql/);
  await assert.rejects(assertStagingReady(accounts),/admin initialization pending/);
  await seedStagingAdmin(migrator,secret.initialize);await seedStagingAdmin(migrator,secret.initialize);
  await assertStagingReady(accounts);
  if(process.argv.includes('--backup-check')){
    const target='npay_restore_drill', archive=join(temp,'staging.cms');
    const operator=new pg.Client({...settings,user:'npay_provisioner',password});
    await operator.connect();
    const recoveryEnv={...localOnly,OPENSSL:openssl,PGHOST:host,PGHOSTADDR:'127.0.0.2',
      PG_BIN:process.env.PG_BIN||'',PGSSLROOTCERT:ca,PGPASSWORD:password,PGDATABASE:'npay_staging'};
    const archiveTool=(args,env)=>execFileSync(process.env.PYTHON||'python',
      [join(root,'infra/staging/database-backup.py'),...args],{cwd:temp,env,encoding:'utf8',windowsHide:true,stdio:'pipe'});
    try{
      await operator.query('CREATE DATABASE npay_restore_drill TEMPLATE template0');
      await operator.query('REVOKE ALL ON DATABASE npay_restore_drill FROM PUBLIC');
      run(openssl,['req','-x509','-newkey','rsa:3072','-nodes','-days','1','-subj','/CN=Ephemeral recovery','-keyout','backup.key','-out','backup.pem']);
      const save=['backup','--cert','backup.pem','--archive',archive];
      const checksum=archiveTool(save,recoveryEnv).trim();
      assert.match(checksum,/^[a-f0-9]{64}$/);
      assert.throws(()=>archiveTool(save,recoveryEnv),/exist/i);
      const restore=['restore','--key','backup.key','--archive',archive,'--sha256',checksum,'--scratch',temp];
      assert.throws(()=>archiveTool(restore,recoveryEnv),/isolated recovery/);
      const dest={...recoveryEnv,PGDATABASE:target};
      assert.throws(()=>archiveTool(restore.map(v=>v==='backup.key'?'server.key':v),dest),/decrypt|recipient|CMS/i);
      assert.throws(()=>archiveTool(restore.map(v=>v===checksum?'0'.repeat(64):v),dest),/SHA-256/);
      archiveTool(restore,dest);
      assert.throws(()=>archiveTool(restore,dest),/empty database/);
      const restored=new pg.Client({...settings,user:'npay_provisioner',password,database:target});
      await restored.connect();
      try{
        await assertStagingReady(restored);
        for(const query of ["SELECT * FROM npay_app.accounts ORDER BY id",
            "SELECT * FROM npay_private.dashboard_scopes ORDER BY admin_id",
            "SELECT * FROM npay_app.staging_migrations ORDER BY kind,name",
            "SELECT relowner,relacl,relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid='npay.transfers'::regclass"]){
          assert.deepEqual((await restored.query(query)).rows,(await operator.query(query)).rows);
        }
        await restored.query('SET ROLE npay_accounts');
        await assert.rejects(restored.query('UPDATE npay_app.accounts SET role=role'),e=>e.code==='42501');
      }finally{await restored.end();}
      console.log('PASS: encrypted archive, complete recovery of staging migration history, admin, scopes and access controls; unsafe restores rejected');
    }finally{await operator.end();}
  }
  const badPassword=new pg.Client({...settings,password:'incorrect-fixture-password'});
  await assert.rejects(badPassword.connect(),e=>e.code==='28P01');await badPassword.end();
  await assert.rejects(accounts.query('CREATE TABLE npay_app.forbidden(i int)'),e=>e.code==='42501');
  await assert.rejects(accounts.query('UPDATE npay_app.accounts SET role=role'),e=>e.code==='42501');
  await assert.rejects(accounts.query('SELECT * FROM npay_app.customer_phone_challenges'),e=>e.code==='42501');
  const operator=await migrator.connect();
  try{
    await operator.query('BEGIN; SET LOCAL ROLE npay_app_owner; GRANT UPDATE ON npay_app.accounts TO npay_accounts; COMMIT');
    await assert.rejects(pool('accounts',secret.api).query('SELECT 1'),/privileges/);
    await operator.query('BEGIN; SET LOCAL ROLE npay_app_owner; REVOKE UPDATE ON npay_app.accounts FROM npay_accounts; COMMIT');
  }finally{operator.release();}
  for(const k of ['NPAY_LIVE_PAYOUTS_ENABLED','NPAY_AGENT_CASH_COLLECTION_ENABLED'])
    assert.throws(()=>stagingSettings('accounts',{...secret.api,[k]:'true'}));
  assert.throws(()=>stagingSettings('accounts',{...secret.api,NPAY_REAL_CUSTOMER_DATA_ENABLED:'false'}));
  for(const v of [secret.api.N_PAY_DB_URL.replace(host,'localhost'),secret.api.N_PAY_DB_URL.replace('npay_staging','npay_local'),secret.api.N_PAY_DB_URL+'?sslmode=disable',secret.api.N_PAY_DB_URL.replace('npay_accounts','npay_worker')])
    assert.throws(()=>stagingSettings('accounts',{...secret.api,N_PAY_DB_URL:v}));
  for(const override of [{ca:undefined},{servername:'different.invalid'}]){
    // Connect directly with a fixed lookup for the hostname-mismatch case.
    const c=new pg.Client({...settings,host:override.servername?'127.0.0.2':host,ssl:{...settings.ssl,...override}});
    await assert.rejects(c.connect(),e=>/certificate|issuer|self.signed|altname/i.test(e.message));await c.end();
  }
  const worker=pool('worker',secret.worker), wc=await worker.connect();try{await ready(wc,stagingSettings('worker',secret.worker));}finally{wc.release();}
  console.log('PASS: applied '+count+' migrations, repeat=0, idempotent admin, database roles, verified TLS, unsafe targets/flags rejected');
  const w=service(['dist/worker/src/main.js','--check'],root,secret.worker);
  assert.equal(await new Promise(r=>w.once('exit',r)),0);
  if(!process.argv.includes('--db-only')){
    service(['dist/api/src/main.js'],root,{...secret.api,PORT:'18410'});
    service(['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','18430'],web,{NODE_ENV:'production',NPAY_SAME_ORIGIN_PROXY:'true'});
    await waitFor('http://127.0.0.1:18410/v1/admin/me',401);await waitFor('http://127.0.0.1:18430/',200);
    if(process.env.NPAY_TEST_NGINX){
      const path=p=>join(temp,p).replaceAll('\\','/');
      const site=readFileSync(join(root,'infra/staging/nginx.conf'),'utf8').replaceAll('npay.nukhbapay.com','localhost')
        .replace('listen 80 ','listen 127.0.0.1:18480 ').replace('listen 443 ','listen 127.0.0.1:18443 ')
        .replaceAll('127.0.0.1:4100','127.0.0.1:18410').replaceAll('127.0.0.1:4300','127.0.0.1:18430')
        .replace('/etc/npay/tls/fullchain.pem','"'+path('server.pem')+'"').replace('/etc/npay/tls/privkey.pem','"'+path('server.key')+'"');
      mkdirSync(path('logs'));mkdirSync(path('temp'));
      writeFileSync(path('nginx.conf'),'events {}\nhttp {default_type application/octet-stream;\n'+site+'\n}');
      const args=['-p',path('.')+'/', '-c','nginx.conf'];
      run(process.env.NPAY_TEST_NGINX,[...args,'-t']);
      const nginx=spawn(process.env.NPAY_TEST_NGINX,[...args,'-g','daemon off;'],{cwd:temp,stdio:'ignore',windowsHide:true});
      proxy={close(){if(nginx.exitCode===null)run(process.env.NPAY_TEST_NGINX,[...args,'-s','quit']);}};
      await waitFor('http://127.0.0.1:18480/',308);
    }else{
    proxy=https.createServer({cert:readFileSync(join(temp,'server.pem')),key:readFileSync(join(temp,'server.key'))},(req,res)=>{
      const upstream=http.request({host:'127.0.0.1',port:req.url.startsWith('/v1/')?18410:18430,path:req.url,method:req.method,headers:req.headers},r=>{res.writeHead(r.statusCode,r.headers);r.pipe(res);});
      upstream.on('error',()=>{res.writeHead(502);res.end();});req.pipe(upstream);
    });
    await new Promise((r,j)=>proxy.once('error',j).listen(18443,'127.0.0.1',r));
    }
    const {chromium,request}=createRequire(join(web,'package.json'))('@playwright/test');
    const client=await request.newContext({ignoreHTTPSErrors:true});
    try{
      // Test-only principals and expiring session fixtures in the disposable TLS cluster.
      const proofs={},operator=await migrator.connect();
      try{
        await operator.query('BEGIN; SET LOCAL ROLE npay_owner');
        for(const role of ['checker','compliance']){
          proofs[role]=randomBytes(32).toString('base64url');
          const {rows:[p]}=await operator.query("INSERT INTO npay.principals(organization_id,subject,role) SELECT organization_id,$1,$1 FROM npay_private.dashboard_scopes RETURNING id,organization_id",[role]);
          const {rows:[k]}=await operator.query("INSERT INTO npay_private.local_operator_keys(organization_id,principal_id,operator_name,enrolled_role,credential_id,public_key,enrolled_at,invite_until) VALUES($1,$2,$3,$3,$3,$4,now(),now()) RETURNING id",[p.organization_id,p.id,role,randomBytes(64)]);
          await operator.query("INSERT INTO npay_private.local_operator_sessions(organization_id,principal_id,key_id,token_digest,challenge_digest,verified_at,expires_at) VALUES($1,$2,$3,$4,$5,now(),now()+interval '14 minutes')",[p.organization_id,p.id,k.id,createHash('sha256').update(proofs[role]).digest(),randomBytes(32)]);
        }
        await operator.query('COMMIT');
      }finally{operator.release();}
      const login=await client.post(origin+'/v1/admin/login',{headers:{Origin:origin},data:{email:secret.initialize.NPAY_ADMIN_EMAIL,password:secret.initialize.NPAY_ADMIN_PASSWORD}});
      assert.equal(login.status(),200);
    await exerciseWorkflows(async(path,status,body,token,key)=>{
      const headers={Origin:origin,...(token&&{Authorization:'Bearer '+token}),...(key&&{'Idempotency-Key':key})};
      const response=await client.fetch(origin+'/v1/'+path,{method:body===undefined?'GET':'POST',headers,data:body});
      assert.equal(response.status(),status,path);
      return response.headers()['content-type']?.includes('application/json')?response.json():null;
    },secret.initialize.NPAY_ADMIN_PASSWORD,proofs);
    }finally{await client.dispose();}
    if(!process.argv.includes('--api-only')){
    browser=await chromium.launch();
    const ctx=await browser.newContext({ignoreHTTPSErrors:true});
    for(const headers of [{Origin:'https://foreign.invalid'},{}])assert.equal((await ctx.request.post(origin+'/v1/admin/login',{headers,data:{}})).status(),403);
    const page=await ctx.newPage(),serverErrors=[];
    page.on('response',r=>{if(r.status()>=500)serverErrors.push(new URL(r.url()).pathname);});
    await page.goto(origin,{waitUntil:'domcontentloaded',timeout:90000});
    await page.locator('[name=email]').fill(secret.initialize.NPAY_ADMIN_EMAIL);await page.locator('[name=password]').fill(secret.initialize.NPAY_ADMIN_PASSWORD);
    await page.getByRole('button',{name:'Sign in',exact:true}).click();const logout=page.getByRole('button',{name:'Sign out',exact:true});await logout.waitFor();
    const [cookie]=(await ctx.cookies()).filter(c=>c.name==='npay_admin_session');assert(cookie.secure&&cookie.httpOnly&&cookie.sameSite==='Strict');
    for(const route of ['agents','workspace/customers','workspace/kyc','workspace/wallets','workspace/topups','finxplor/drafts/monitoring']){
      assert.equal((await ctx.request.get(origin+'/v1/admin/'+route)).status(),200,route);
    }
    await page.locator('nav a[href="#agents"]').click();
    await page.reload();await logout.waitFor();
    await page.locator('nav a[href="#agents"][aria-current="page"]').waitFor();
    assert.equal((await ctx.request.post(origin+'/v1/mobile/workspace/customers',{headers:{Origin:origin},data:{}})).status(),403);
    assert.equal((await ctx.request.post(origin+'/v1/admin/payout-verification',{headers:{Origin:origin},data:{}})).status(),403);
    assert.equal((await ctx.request.post(origin+'/v1/admin/logout',{headers:{Origin:'https://foreign.invalid'}})).status(),403);
    await logout.click();await page.locator('[name=email]').waitFor();
    assert.equal((await ctx.request.get(origin+'/v1/admin/me',{headers:{Cookie:'npay_admin_session='+cookie.value}})).status(),401);
    assert.deepEqual(serverErrors,[]);
    console.log('PASS: real Next login, protected agents read, reload, cookie flags, CSRF, transaction block, logout and revoked session');
    }
  }
}catch(error){
  if(started){
    const diagnostics=readFileSync(join(temp,'db.log'),'utf8').split(/\r?\n/).filter(line=>/ERROR:  (permission denied for (table|schema|function|sequence)|column reference .* is ambiguous|function .* does not exist|query would be affected by row-level security|new row violates row-level security)/.test(line));
    console.error(diagnostics.slice(-4).join('\n'));
  }
  console.error(error.message);throw error;
}finally{
  if(browser)await browser.close();if(proxy)proxy.close();
  for(const c of children)if(c.exitCode===null)c.kill();
  await Promise.allSettled(pools.map(p=>p.end()));dns.lookup=original;
  if(started)pgctl('-m','fast','-w','stop');
  try{if(dirname(realpathSync(temp))===realpathSync(tmpdir()))rmSync(temp,{recursive:true,force:true,maxRetries:5});}catch{console.warn('Temporary test directory still in use: '+temp);}
}
