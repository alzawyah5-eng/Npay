import {execFileSync} from 'node:child_process';
import {readFile,writeFile,rename,mkdir,copyFile} from 'node:fs/promises';
import {parseEnv} from 'node:util';
import {randomBytes,pbkdf2Sync,createHmac,createHash} from 'node:crypto';
import {verifyContainer} from './dedicated-container.mjs';
import {databaseRoles} from '../../database/target.mjs';
import {fileURLToPath} from 'node:url';

export function adminSQL(database,sql) {
  if(database!=='npay_local'&&!/^npay_test_[a-z0-9_]{1,41}$/.test(database)) throw new Error('Invalid administrative target');
  try {
    return execFileSync('docker',['--context','desktop-linux','exec','-i','npay-postgres','psql','-X','-qAtw',
      '--set','ON_ERROR_STOP=1','--username','npay_admin','--dbname',database],{
      input:sql,encoding:'utf8',timeout:30000,windowsHide:true,stdio:['pipe','pipe','pipe']}).trim();
  } catch {throw new Error('Npay administrative SQL failed; private input suppressed');}
}
export function bootstrapDatabase(database) {
  const target=database==='npay_local'||/^npay_test_[a-z0-9_]{1,41}$/.test(database);
  if(!target)throw new Error('Invalid database name');
  adminSQL(database,`BEGIN;
    REVOKE ALL ON DATABASE "${database}" FROM PUBLIC;
    REVOKE ALL ON SCHEMA public FROM PUBLIC;
    GRANT CREATE,CONNECT ON DATABASE "${database}" TO npay_owner;
    GRANT CONNECT ON DATABASE "${database}" TO npay_migrator,npay_api,npay_worker,npay_reconciler,npay_auditor;
    COMMIT;`);
}
export function verifier(password) {
  const salt=randomBytes(16),key=pbkdf2Sync(password,salt,4096,32,'sha256');
  const hmac=label=>createHmac('sha256',key).update(label).digest();
  return 'SCRAM-SHA-256$4096:'+salt.toString('base64')+'$'+createHash('sha256').update(hmac('Client Key')).digest('base64')+':'+hmac('Server Key').toString('base64');
}
async function bootstrap(){
  verifyContainer();
  const envFile=new URL('../../.env',import.meta.url),original=await readFile(envFile,'utf8').catch(async e=>{
    if(e.code!=='ENOENT')throw e;
    const template=await readFile(new URL('../../.env.example',import.meta.url),'utf8');
    return template.replace(/^NPAY_(ENCRYPTION|LOOKUP|WEBHOOK)_KEY=$/gm,(_,name)=>'NPAY_'+name+'_KEY='+randomBytes(32).toString('hex'));
  });
  const env=parseEnv(original);
  for(const [key,value] of Object.entries({NPAY_ENV:'local',NPAY_PROVIDER_MODE:'mock',NPAY_LIVE_PAYOUTS_ENABLED:'false',NPAY_REAL_CUSTOMER_DATA_ENABLED:'false',NPAY_AGENT_CASH_COLLECTION_ENABLED:'false',NPAY_ID_VERIFICATION_MODE:'mock'}))
    if(env[key]!==value)throw new Error('Unsafe local configuration: '+key);
  const preflight=adminSQL('npay_local',`SELECT current_database()='npay_local' AND current_user='npay_admin'
    AND current_setting('server_version_num')::int/10000=17
    AND NOT EXISTS(SELECT FROM pg_roles WHERE rolname IN ('npay_owner','npay_migrator','npay_api','npay_worker','npay_reconciler','npay_auditor'))
    AND NOT EXISTS(SELECT FROM pg_namespace WHERE nspname LIKE 'npay%')
    AND NOT EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','f','S','m'));`);
  if(preflight!=='t')throw new Error('Bootstrap is for an empty verified database with new roles. Existing state needs inspection.');
  await mkdir(new URL('../../private/',import.meta.url),{recursive:true});
  const credentials={},ddl=['CREATE ROLE npay_owner NOLOGIN;'];
  for(const [variable,name] of Object.values(databaseRoles)){
    const password=randomBytes(32).toString('base64url');
    const url=new URL('postgresql://127.0.0.1:5433/npay_local');url.username=name;url.password=password;
    credentials[variable]=url.href;
    ddl.push(`CREATE ROLE ${name} LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${verifier(password)}';`);
  }
  const filtered=original.split(/\r?\n/).filter(l=>!/^NPAY_(?:DATABASE_URL|MIGRATION_URL|MIGRATION_DATABASE_URL|WORKER_DATABASE_URL|RECONCILER_DATABASE_URL|AUDITOR_DATABASE_URL|MIGRATOR_PASSWORD)=/.test(l));
  const next=filtered.join('\n').trimEnd()+'\n'+Object.entries(credentials).map(([k,v])=>k+'='+v).join('\n')+'\n';
  const staged=new URL('../../.env.dedicated-pending',import.meta.url);
  await writeFile(staged,next,{flag:'wx',mode:0o600});
  try{await copyFile(envFile,new URL('../../private/pre-dedicated-'+Date.now()+'.env',import.meta.url));}catch(e){if(e.code!=='ENOENT')throw e;}
  adminSQL('npay_local','BEGIN;\n'+ddl.join('\n')+'\nGRANT npay_owner TO npay_migrator WITH INHERIT FALSE, SET TRUE;\nCOMMIT;');
  bootstrapDatabase('npay_local');
  await rename(staged,envFile);
  console.log('Dedicated roles provisioned and private environment switched. Previous configuration preserved in backend/private.');
}
if(process.argv[1]===fileURLToPath(import.meta.url))await bootstrap();
