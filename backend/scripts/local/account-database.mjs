import {randomBytes} from 'node:crypto';
import {readFile,writeFile,rename,mkdir,unlink} from 'node:fs/promises';
import {parseEnv} from 'node:util';
import {adminSQL,verifier} from './bootstrap-dedicated.mjs';
import {verifyContainer} from './dedicated-container.mjs';
import {accountPool} from '../../database/accounts.mjs';

async function prepare(){
  verifyContainer();
  const path=new URL('../../.env',import.meta.url),original=await readFile(path,'utf8'),env=parseEnv(original);
  if(env.NPAY_ENV!=='local')throw Error('Local environment required.');
  const folder=new URL('../../private/',import.meta.url),pending=new URL('accounts-connection.pending',folder);
  await mkdir(folder,{recursive:true});
  const state=JSON.parse(adminSQL('npay_local',`SELECT json_build_object('db',current_database(),'role',EXISTS(SELECT FROM pg_roles WHERE rolname='npay_accounts'),
    'schema',EXISTS(SELECT FROM pg_namespace WHERE nspname='npay_app'))`));
  if(state.db!=='npay_local'||state.role!==state.schema)throw Error('Unexpected database setup.');
  let url;
  if(state.role && process.argv.includes('--recover-account-login')){
    const safe=adminSQL('npay_local',"SELECT EXISTS (SELECT FROM pg_roles r JOIN pg_namespace n ON n.nspowner=r.oid WHERE r.rolname='npay_accounts' AND n.nspname='npay_app' AND r.rolcanlogin AND NOT(r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication) AND NOT EXISTS(SELECT FROM pg_auth_members m WHERE m.member=r.oid))");
    if(safe.trim()!=='t')throw Error('Unexpected account role privileges or schema owner.');
    let password;
    try{url=await readFile(pending,'utf8');accountPool({...env,N_PAY_DB_URL:url});password=new URL(url).password;}
    catch(e){if(e.code!=='ENOENT')throw e;password=randomBytes(32).toString('base64url');url='postgresql://npay_accounts:'+password+'@127.0.0.1:5433/npay_local';await writeFile(pending,url,{mode:0o600,flag:'wx'});}
    adminSQL('npay_local',"ALTER ROLE npay_accounts PASSWORD '"+verifier(password)+"'");
  }else if(state.role){
    try{url=await readFile(pending,'utf8');}catch(e){if(e.code!=='ENOENT')throw e;url=env.N_PAY_DB_URL;}
  }else{
    const password=randomBytes(32).toString('base64url');
    url='postgresql://npay_accounts:'+password+'@127.0.0.1:5433/npay_local';
    await writeFile(pending,url,{mode:0o600,flag:'wx'});
    adminSQL('npay_local',`BEGIN; CREATE ROLE npay_accounts LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD '${verifier(password)}';
      GRANT CONNECT ON DATABASE npay_local TO npay_accounts;
      CREATE SCHEMA npay_app AUTHORIZATION npay_accounts;
      REVOKE ALL ON SCHEMA npay_app FROM PUBLIC; COMMIT;`);
  }
  const pool=accountPool({...env,N_PAY_DB_URL:url});
  try{
    const {rows:[r]}=await pool.query("SELECT current_database() AS db, current_user AS role");
    if(r.db!=='npay_local'||r.role!=='npay_accounts')throw Error('Connection identity mismatch.');
  }finally{await pool.end();}
  if(env.N_PAY_DB_URL!==url){
    const latest=await readFile(path,'utf8');if(!/^N_PAY_DB_URL=/m.test(latest))throw Error('Missing N_PAY_DB_URL field.');
    const scratch=new URL('../../.env.accounts-new',import.meta.url);
    await writeFile(scratch,latest.replace(/^N_PAY_DB_URL=[^\r\n]*/m,()=> 'N_PAY_DB_URL='+url),{mode:0o600,flag:'wx'});await rename(scratch,path);
  }
  await unlink(pending).catch(e=>{if(e.code!=='ENOENT')throw e;});
  console.log('Verified npay_accounts on 127.0.0.1:5433/npay_local. N_PAY_DB_URL is ready.');
}
prepare().catch(e=>{console.error(e.code?'Account database setup failed ('+e.code+').':e.cmd?'Docker inspection failed.':e.message);process.exitCode=1;});
