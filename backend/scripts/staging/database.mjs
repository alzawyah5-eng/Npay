import pg from 'pg';
import {pathToFileURL} from 'node:url';
import {readFile} from 'node:fs/promises';
import {stagingPool,stagingSettings,stagingRoles} from '../../database/staging.mjs';
import {migrateStaging,seedStagingAdmin} from '../../database/staging-migrations.mjs';
import {verifier} from '../local/bootstrap-dedicated.mjs';

// One-time role bootstrap on a newly created, dedicated RDS instance.
export async function bootstrapStaging(env) {
  const base=stagingSettings('migrator',env);
  if (!env.NPAY_RDS_BOOTSTRAP_PASSWORD)throw Error('Missing bootstrap credential');
  const client=new pg.Client({...base,user:'npay_provisioner',password:env.NPAY_RDS_BOOTSTRAP_PASSWORD});
  await client.connect();
  try{
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(668729)');
    const {rows:[r]}=await client.query(`SELECT current_database() AS db,current_user AS login,
      current_setting('server_version_num')::int/10000 AS major,
      (SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS tls,
      EXISTS(SELECT FROM pg_roles WHERE rolname LIKE 'npay%' AND rolname<>current_user) OR
      EXISTS(SELECT FROM pg_namespace WHERE nspname LIKE 'npay%') AS occupied`);
    if(r.db!=='npay_staging'||r.login!=='npay_provisioner'||r.major!==17||!r.tls||r.occupied)throw Error('Fresh dedicated staging database required');
    await client.query('CREATE ROLE npay_owner NOLOGIN; CREATE ROLE npay_app_owner NOLOGIN');
    for(const role of Object.keys(stagingRoles)){
      const {user,password}=stagingSettings(role,env);
      await client.query('CREATE ROLE '+user+' LOGIN NOINHERIT PASSWORD '+pg.escapeLiteral(verifier(password)));
    }
    await client.query(`REVOKE ALL ON DATABASE npay_staging FROM PUBLIC;
      REVOKE CREATE ON SCHEMA public FROM PUBLIC;
      GRANT CREATE ON DATABASE npay_staging TO npay_owner,npay_app_owner;
      GRANT CONNECT ON DATABASE npay_staging TO npay_accounts,npay_api,npay_worker,npay_reconciler,npay_auditor,npay_migrator;
      GRANT npay_owner,npay_app_owner TO npay_migrator WITH INHERIT FALSE, SET TRUE`);
    await client.query('COMMIT');
  }catch(e){await client.query('ROLLBACK');throw e;}finally{await client.end();}
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const [action,secretFile]=process.argv.slice(2);
  const env=secretFile?{...process.env,...JSON.parse(await readFile(secretFile,'utf8'))}:process.env;
  if(action==='bootstrap')await bootstrapStaging(env);
  else{
    const pool=stagingPool(stagingSettings('migrator',env));
    try{
      if(action==='migrate')console.log('Applied staging migrations:',await migrateStaging(pool));
      else if(action==='seed-admin')await seedStagingAdmin(pool,env);
      else throw Error('Use bootstrap, migrate or seed-admin');
    }finally{await pool.end();}
  }
}
