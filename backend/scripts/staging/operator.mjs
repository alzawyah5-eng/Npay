// Run from the authorized Windows workstation. RDS stays private behind SSM.
import {execFileSync,spawn} from 'node:child_process';
import {join,delimiter} from 'node:path';
import {createInterface} from 'node:readline/promises';
import {randomBytes,createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {stagingSettings,stagingPool} from '../../database/staging.mjs';
import {assertStagingWorkflowCapabilitiesAsOwner,migrateStaging,pendingStagingMigrations} from '../../database/staging-migrations.mjs';
import {startOperatorServer} from '../local/operator-server.mjs';
import {operatorKey} from '../local/operator-keystore.mjs';

const action=process.argv[2];
if(!['migrate','invite','serve','check','repair-history'].includes(action))throw Error('Choose migrate, invite, serve, check or repair-history.');
if(action==='invite'&&!process.stdin.isTTY)throw Error('Use an interactive PowerShell prompt.');
const region='eu-north-1',profile='npay-staging',instance='i-05c734431363e9fb5';
const root=join(process.env.LOCALAPPDATA,'Npay');
const env={...process.env};
for(const k of Object.keys(env))if(k.startsWith('AWS_'))delete env[k];
env.PATH=join(root,'OperatorTools/PluginLayout/amd64/Amazon/SessionManagerPlugin/bin')+delimiter+process.env.PATH;
const cli=['--region',region,'--profile',profile,'--no-cli-pager','--output','json'];
function aws(...args){
  const output=execFileSync('aws',[...cli,...args],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
  return JSON.parse(output.toString());
}
if(aws('sts','get-caller-identity').Account!=='277601384303')throw Error('Wrong Npay staging account.');
const rds=aws('rds','describe-db-instances','--db-instance-identifier','npay-staging').DBInstances[0];
if(rds.DBName!=='npay_staging'||rds.PubliclyAccessible||!rds.StorageEncrypted||rds.EngineVersion!=='17.12')throw Error('Unexpected RDS configuration.');
const useRuntime=action==='serve';
const bundle=JSON.parse(aws('secretsmanager','get-secret-value','--secret-id','/npay/staging/'+(useRuntime?'api':'migration')).SecretString);
if(bundle.NPAY_RDS_HOST!==rds.Endpoint.Address)throw Error('Unexpected staging endpoint.');
bundle.NPAY_RDS_CA_FILE=join(root,'OperatorTools/eu-north-1-bundle.pem');
const settings=stagingSettings(useRuntime?'accounts':'migrator',bundle);
const port=15433;
const params='host='+settings.host+',portNumber=5432,localPortNumber='+port;
let tunnel,opening;
function closeTunnel(){
  const current=tunnel;
  tunnel=undefined;
  if(!current)return;
  if(current.session)try{aws('ssm','terminate-session','--session-id',current.session);}catch{}
  current.child.kill();
}
async function openTunnel(){
  const child=spawn('aws',[...cli,'ssm','start-session','--target',instance,'--document-name','AWS-StartPortForwardingSessionToRemoteHost','--parameters',params],
    {env,windowsHide:true,stdio:['ignore','pipe','pipe']});
  const current={child,ready:false,ended:false,session:undefined};
  tunnel=current;
  let output='';
  child.stdout.on('data',chunk=>{
    output=(output+chunk).slice(-4096);
    current.session??=output.match(/Starting session with SessionId:\s*([\w.-]+)/)?.[1];
    if(output.includes('Waiting for connections')||output.includes('opened for sessionId'))current.ready=true;
  });
  child.stderr.resume();
  child.on('error',()=>{current.ended=true;});
  child.once('exit',()=>{current.ended=true;});
  for(let i=0;!current.ready&&!current.ended&&i<250;i++)await delay(200);
  if(!current.ready||current.ended){
    closeTunnel();
    throw Error('Could not open the Npay staging SSM tunnel on port '+port+'.');
  }
}
function ensureTunnel(){
  if(opening)return opening;
  if(tunnel?.ready&&!tunnel.ended)return;
  closeTunnel();
  opening=openTunnel().finally(()=>{opening=undefined;});
  return opening;
}
const db=stagingPool({...settings,host:'127.0.0.1',port});
db.on('error',()=>console.error('A staging database connection closed.'));
let server;
try {
  if(!useRuntime){
    await ensureTunnel();
    await db.query('SELECT 1');
  }
  if(action==='check')console.log('Staging database role, private RDS target and certificate verified.');
  if(action==='migrate'){
    const count=await migrateStaging(db);
    console.log('Staging permissions applied. Historical migrations newly applied: '+count);
  }
  if(action==='repair-history'){
    const client=await db.connect();
    try{
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE npay_owner');
      await client.query('DELETE FROM npay_meta.schema_migrations WHERE sequence>=60');
      await client.query('SET LOCAL ROLE npay_app_owner');
      await client.query("DELETE FROM npay_app.staging_migrations WHERE kind='dedicated' AND name>= '060_'");
      await client.query(`SET LOCAL ROLE npay_owner;
        CREATE OR REPLACE FUNCTION npay_private.register_staging_fixture(
          account_ uuid,request_ uuid,digest_ bytea,id_hmac_ bytea,profile_ bytea,phone_ bytea,
          front_ bytea,back_ bytea,front_digest_ bytea,back_digest_ bytea,
          dob_ date,issued_ date,expiry_ date,revise_ uuid,phone_verified_ boolean
        ) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $compat$
        BEGIN
          RETURN npay_private.mobile_register_customer(
            account_,request_,digest_,id_hmac_,profile_,phone_,front_,back_,front_digest_,back_digest_,
            dob_,issued_,expiry_,revise_,phone_verified_
          );
        END
        $compat$;
        REVOKE ALL ON FUNCTION npay_private.register_staging_fixture(
          uuid,uuid,bytea,bytea,bytea,bytea,bytea,bytea,bytea,bytea,date,date,date,uuid,boolean
        ) FROM PUBLIC;
        GRANT EXECUTE ON FUNCTION npay_private.register_staging_fixture(
          uuid,uuid,bytea,bytea,bytea,bytea,bytea,bytea,bytea,bytea,date,date,date,uuid,boolean
        ) TO npay_accounts`);
      await client.query('COMMIT');
      console.log('Restored migration history to the last known staging baseline.');
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }
  if(action==='check'||action==='migrate'){
    const client=await db.connect();
    try{
      await client.query('BEGIN READ ONLY; SET LOCAL ROLE npay_app_owner');
      const pending=await pendingStagingMigrations(client);
      if(pending.length)throw Error('Staging migrations pending: '+pending.join(', '));
      console.log('Staging migration history verified. No pending migrations.');
      await assertStagingWorkflowCapabilitiesAsOwner(client);
      console.log('Staging workflow function privileges verified.');
    }finally{
      try{await client.query('ROLLBACK');}finally{client.release();}
    }
  }
  if(action==='serve'||action==='invite'){
    const file=join(root,'OperatorVault','staging-passkey-issuer.dpapi');
    const key=await operatorKey(action==='invite',file);
    if(action==='serve'){
      const operatorDb={async query(...args){
        await ensureTunnel();
        const current=tunnel;
        try{return await db.query(...args);}
        catch(error){
          if(current && ['ECONNREFUSED','ECONNRESET','EPIPE','ETIMEDOUT','08006','57P01'].includes(error.code))current.ended=true;
          throw error;
        }
      }};
      server=await startOperatorServer(operatorDb,key,4111,()=>{},'Npay staging',bundle.NPAY_ADMIN_ORIGIN);
      console.log('Staging operator sign-in: '+server.origin+' (Ctrl+C to finish)');
      await new Promise(resolve=>process.once('SIGINT',resolve));
    }else{
      const prompt=createInterface({input:process.stdin,output:process.stdout});
      const client=await db.connect();
      try{
        const role=(await prompt.question('Operator role (checker, compliance): ')).trim();
        const label=(await prompt.question('Verified operator work email: ')).trim().toLowerCase();
        if(!['checker','compliance'].includes(role)||!/^\S+@[^\s@]+\.[^\s@]+$/.test(label)||label.length>100)throw Error('Invalid role or email.');
        const invitation=randomBytes(32).toString('base64url'), hash=v=>createHash('sha256').update(v).digest();
        await client.query('BEGIN; SET LOCAL ROLE npay_owner; SELECT pg_advisory_xact_lock(668729)');
        await client.query("INSERT INTO npay_private.local_passkey_issuer(name,key_digest) VALUES('npay-local',$1) ON CONFLICT(name) DO NOTHING",[hash(key)]);
        if(!(await client.query('SELECT FROM npay_private.local_passkey_issuer WHERE key_digest=$1',[hash(key)])).rowCount)throw Error('Restore the staging issuer key.');
        const scopes=(await client.query('SELECT DISTINCT organization_id FROM npay_private.dashboard_scopes')).rows;
        if(scopes.length!==1)throw Error('Expected exactly one staging organization.');
        const org=scopes[0].organization_id, subject='npay/staging/operator/'+label;
        await client.query('INSERT INTO npay.principals(organization_id,subject,role) VALUES($1,$2,$3) ON CONFLICT(organization_id,subject) DO NOTHING',[org,subject,role]);
        const p=(await client.query('SELECT id FROM npay.principals WHERE organization_id=$1 AND subject=$2 AND role=$3 AND active FOR UPDATE',[org,subject,role])).rows[0];
        if(!p)throw Error('This operator already has another role or is inactive.');
        await client.query('UPDATE npay_private.local_operator_keys SET revoked_at=now() WHERE principal_id=$1 AND enrolled_at IS NULL AND invite_until<=now() AND revoked_at IS NULL',[p.id]);
        if((await client.query('SELECT FROM npay_private.local_operator_keys WHERE principal_id=$1 AND revoked_at IS NULL',[p.id])).rowCount)throw Error('An invitation or passkey is already active.');
        await client.query("INSERT INTO npay_private.local_operator_keys(organization_id,principal_id,enrolled_role,operator_name,invite_digest,invite_until) VALUES($1,$2,$3,$4,$5,now()+interval '10 minutes')",[org,p.id,role,label,hash(invitation)]);
        await client.query('COMMIT');
        // Only the signed-in Windows user's clipboard receives the one-time invite.
        execFileSync('powershell.exe',['-NoProfile','-Command','Set-Clipboard -Value ([Console]::In.ReadToEnd())'],
          {input:'http://localhost:4111/#invite='+invitation,windowsHide:true,stdio:['pipe','ignore','pipe']});
        console.log('Single-use invitation copied. Run serve and open the link within 10 minutes.');
      }catch(e){await client.query('ROLLBACK');throw e;}finally{prompt.close();client.release();}
    }
    key.fill(0);
  }
}catch(e){console.error('Staging operator command failed:',e.code||(!e.cmd?e.message:'AWS command failed'));process.exitCode=1;}
finally{
  if(server)await server.close();
  await db.end();
  closeTunnel();
}
