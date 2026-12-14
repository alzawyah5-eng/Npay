import pg from 'pg';
import {stagingPool,stagingSettings} from './staging.mjs';
import {readFile,readdir} from 'node:fs/promises';
import {createHash,randomBytes,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';

const derive=promisify(scrypt);
const migrationDir=new URL(import.meta.url.includes('/dist/database/')?'../../database/accounts/':'./accounts/',import.meta.url);
export const digest=value=>createHash('sha256').update(value).digest();
export function accountPool(env){
  if(env.NPAY_ENV==='staging')return stagingPool(stagingSettings('accounts',env));
  let u;
  try{u=new URL(env.N_PAY_DB_URL);}catch{throw Error('Set a valid N_PAY_DB_URL in backend/.env.');}
  if(env.NPAY_ENV!=='local'||env.NPAY_DISPOSABLE_DATABASE||!['postgres:','postgresql:'].includes(u.protocol)||
     !['localhost','127.0.0.1'].includes(u.hostname)||u.port!=='5433'||u.pathname!=='/npay_local'||
     u.username!=='npay_accounts'||!u.password||u.search||u.hash)throw Error('N_PAY_DB_URL must target the dedicated npay_accounts login on loopback:5433/npay_local.');
  return new pg.Pool({connectionString:u.href,application_name:'npay-accounts',max:8,connectionTimeoutMillis:30000,
    statement_timeout:15000,options:'-c search_path=pg_catalog'});
}
export function accountInput(input){
  const name=typeof input?.name==='string'?input.name.trim():'';
  const email=typeof input?.email==='string'?input.email.trim().toLowerCase():'';
  const password=input?.password;
  if(!name||name.length>100||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||typeof password!=='string'||password.length<8||password.length>128)
    throw Object.assign(Error('Enter a name, valid email and a password of 8 to 128 characters.'),{status:400});
  return {name,email,password};
}
export async function hashPassword(password){
  const salt=randomBytes(32).toString('hex');
  return 'scrypt$'+salt+'$'+(await derive(password,salt,64)).toString('hex');
}
export async function matchesPassword(password,hash){
  const [method,salt,encoded]=hash.split('$');
  if(method!=='scrypt'||!salt||!encoded||typeof password!=='string'||password.length>128)return false;
  const computed=await derive(password,salt,64),saved=Buffer.from(encoded,'hex');
  return saved.length===computed.length&&timingSafeEqual(saved,computed);
}
export async function accountMigrationPlan(client){
  const exists=(await client.query("SELECT to_regclass('npay_app.schema_migrations') AS registry")).rows[0].registry;
  const history=exists?(await client.query('SELECT filename,checksum FROM npay_app.schema_migrations ORDER BY filename')).rows:[];
  const files=(await readdir(migrationDir)).filter(f=>f.endsWith('.sql')).sort();
  if(history.length>files.length)throw Error('Account migration file missing.');
  const pending=[];
  for(const [i,file] of files.entries()){
    if(!file.startsWith(String(i+1).padStart(3,'0')+'_'))throw Error('Invalid account migration sequence.');
    const bytes=await readFile(new URL(file,migrationDir)),checksum=digest(bytes).toString('hex');
    if(history[i]){
      if(history[i].filename!==file||history[i].checksum!==checksum)throw Error('Account migration history mismatch.');
    }else pending.push({file,bytes,checksum});
  }
  return pending;
}
export async function bootstrapAccounts(pool,env){
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query("SET LOCAL statement_timeout='90s'");
    await client.query("SET LOCAL lock_timeout='12s'");
    await client.query('SELECT pg_advisory_xact_lock(78433211)');
    const schema=await client.query("SELECT 1 FROM pg_namespace WHERE nspname='npay_app'");
    if(!schema.rows.length)await client.query('CREATE SCHEMA npay_app');
    await client.query('CREATE TABLE IF NOT EXISTS npay_app.schema_migrations (filename text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
    const pending=await accountMigrationPlan(client);
    for(const migration of pending){
      await client.query(migration.bytes.toString('utf8'));
      await client.query('INSERT INTO npay_app.schema_migrations(filename,checksum) VALUES($1,$2)',[migration.file,migration.checksum]);
    }
    const {rows:[admin]}=await client.query("SELECT id FROM npay_app.accounts WHERE role='admin'");
    if(!admin){
      let seed;
      try{seed=accountInput({name:env.NPAY_ADMIN_NAME,email:env.NPAY_ADMIN_EMAIL,password:env.NPAY_ADMIN_PASSWORD});}
      catch{throw Error('Fill NPAY_ADMIN_NAME, NPAY_ADMIN_EMAIL and NPAY_ADMIN_PASSWORD (8–128 characters) in backend/.env for first startup.');}
      await client.query("INSERT INTO npay_app.accounts(name,email,password_hash,role) VALUES($1,$2,$3,'admin')",[seed.name,seed.email,await hashPassword(seed.password)]);
    }
    await client.query('COMMIT');
    return {applied:pending.length,adminSeeded:!admin};
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}
