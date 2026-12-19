import pg from 'pg';
import {readFileSync} from 'node:fs';
import {isAbsolute} from 'node:path';

export const stagingRoles = Object.freeze({
  accounts: ['N_PAY_DB_URL','npay_accounts'], api: ['NPAY_DATABASE_URL','npay_api'],
  worker: ['NPAY_WORKER_DATABASE_URL','npay_worker'], migrator: ['NPAY_MIGRATION_DATABASE_URL','npay_migrator'],
  auditor: ['NPAY_AUDITOR_DATABASE_URL','npay_auditor'], reconciler: ['NPAY_RECONCILER_DATABASE_URL','npay_reconciler'],
});
export function verifyStaging(env) {
  if(env.NPAY_ENV!== 'staging'||env.NODE_ENV!== 'production')
    throw Error('Invalid staging environment.');
  const realOnboarding=env.NPAY_REAL_CUSTOMER_DATA_ENABLED==='true';
  const mockMode=env.NPAY_PROVIDER_MODE==='mock'&&env.NPAY_ID_VERIFICATION_MODE==='mock';
  const realMode=env.NPAY_PROVIDER_MODE==='sandbox'&&env.NPAY_ID_VERIFICATION_MODE==='manual';
  if(!mockMode&&!realMode)
    throw Error('Invalid staging provider or identity mode.');
  if(realMode&&!realOnboarding)
    throw Error('Sandbox staging requires real customer onboarding.');
  if(realOnboarding&&!realMode)
    throw Error('Real staging onboarding requires sandbox provider and manual identity mode.');
  if(!realOnboarding&&mockMode&&env.NPAY_CUSTOMER_PHONE_VERIFICATION_REQUIRED==='true')
    throw Error('Legacy mock staging does not enable real phone verification.');
  if(realOnboarding){
    if(env.NPAY_CUSTOMER_PHONE_VERIFICATION_REQUIRED!=='true'||
       !env.NPAY_TWILIO_ACCOUNT_SID||!env.NPAY_TWILIO_AUTH_TOKEN||!env.NPAY_TWILIO_FROM)
      throw Error('Staging real onboarding requires Twilio account credentials and sender.');
  }
  if(env.NPAY_LIVE_PAYOUTS_ENABLED!=='false'||env.NPAY_AGENT_CASH_COLLECTION_ENABLED!=='false')
    throw Error('Staging live payouts and agent cash collection must remain disabled.');
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === '0' ||
      (env.NPAY_BIND_HOST && env.NPAY_BIND_HOST !== '127.0.0.1')) throw Error('Unsafe staging transport setting');
  for (const [key,value] of Object.entries(env)) {
    if (!value) continue;
    if (/^(PHOTONPAY_|FINXPLOR_|NPAY_(PHOTONPAY_|IDP_|DISPOSABLE_DATABASE$|TEST_MODE$|MIGRATION_URL$))/.test(key)
      || (key === 'NPAY_NONPROD_PHONE_TRANSFER_BYPASS' && value !== 'false')) throw Error('Incompatible staging setting: '+key);
  }
}
export function stagingSettings(role, env) {
  verifyStaging(env);
  const [key,user] = stagingRoles[role];
  const host = env.NPAY_RDS_HOST;
  if (!/^npay-staging(?:-[a-z0-9-]+)?\.[a-z0-9]+\.[a-z0-9-]+\.rds\.amazonaws\.com$/.test(host ?? '') ||
    !isAbsolute(env.NPAY_RDS_CA_FILE ?? '')) throw Error('Expected exact Npay staging RDS instance endpoint and CA file');
  let url;
  try { url = new URL(env[key]); } catch { throw Error('Invalid '+key); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== host ||
    (url.port && url.port !== '5432') || url.pathname !== '/npay_staging' ||
    url.username !== user || !url.password || url.search || url.hash) throw Error('Unexpected staging target for '+key);
  return {host, port:5432, database:'npay_staging',user,password:decodeURIComponent(url.password),
    ssl:{ca:readFileSync(env.NPAY_RDS_CA_FILE,'utf8'),servername:host,rejectUnauthorized:true,minVersion:'TLSv1.2'},
    options:'-c search_path=pg_catalog', application_name:'npay-staging-'+role,
    connectionTimeoutMillis:8000, statement_timeout:role==='migrator'?120000:15000,
    idle_in_transaction_session_timeout:30000};
}
export async function verifyStagingLogin(client,settings) {
  const {rows:[r]}=await client.query(`SELECT current_database() AS db,current_user AS actor,session_user AS login,
    current_setting('server_version_num')::int/10000 AS major,
    (SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS encrypted,
    EXISTS(SELECT FROM pg_roles WHERE pg_has_role(current_user,oid,'MEMBER') AND
      (rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls OR rolreplication OR
       rolname LIKE 'rds\\_%' OR rolname LIKE 'pg\\_%')) AS elevated,
    EXISTS(SELECT FROM pg_roles WHERE rolname<>current_user AND pg_has_role(current_user,oid,'MEMBER')
      AND NOT (current_user='npay_migrator' AND rolname IN ('npay_owner','npay_app_owner'))) AS membership,
    has_database_privilege(current_user,current_database(),'CREATE') OR
    EXISTS(SELECT FROM pg_namespace WHERE (nspname LIKE 'npay%' OR nspname='public')
      AND has_schema_privilege(current_user,oid,'CREATE')) AS ddl,
    EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='npay_app' AND c.relkind IN ('r','p') AND
      (has_table_privilege(current_user,c.oid,'UPDATE,TRUNCATE') OR
       (has_table_privilege(current_user,c.oid,'INSERT,DELETE') AND
        (current_user<>'npay_accounts' OR c.relname<>'sessions')))) AS unsafe_writes,
    EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname IN ('public','npay','npay_meta','npay_private','npay_app') AND c.relowner=current_user::regrole) AS owns`);
  if(r.db!=='npay_staging'||r.actor!==settings.user||r.login!==settings.user||r.major!==17||
    !r.encrypted||r.elevated||r.membership||r.owns||r.ddl||r.unsafe_writes) throw Error('Unexpected staging database identity, TLS or privileges');
}
// Validate every physical connection before the pool lends it to application code.
export function stagingPool(settings) {
  class VerifiedClient extends pg.Client {
    connect(callback) {
      if (!callback) return new Promise((resolve,reject)=>this.connect(e=>e?reject(e):resolve()));
      super.connect(error=>{
        if (error) return callback(error);
        verifyStagingLogin(this,settings).then(()=>callback(null), e=>{this.end().catch(()=>{});callback(e);});
      });
    }
  }
  return new pg.Pool({...settings,Client:VerifiedClient,max:8,idleTimeoutMillis:30000});
}
export function stagingKey(env,name) {
  if(!/^[0-9a-f]{64}$/.test(env[name]??'')) throw Error('Missing staging key: '+name);
  return Buffer.from(env[name],'hex');
}
