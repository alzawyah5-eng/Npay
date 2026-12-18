import {readFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {checkIdentity} from './target.mjs';
const directory=new URL(import.meta.url.includes('/dist/database/')?'../../database/dedicated/':'./dedicated/',import.meta.url);
export async function readPlan(){
  const manifest=JSON.parse(await readFile(new URL('manifest.json',directory),'utf8'));
  // Keep protected migration snapshots/backups beside the migration set without
  // treating them as executable migrations. Only numbered canonical files run.
  const files=(await readdir(directory)).filter(n=>/^\d{3}_[a-z0-9_]+\.sql$/i.test(n)).sort();
  if(!manifest.length||manifest.length!==files.length)throw new Error('Incomplete migration manifest');
  return Promise.all(manifest.map(async(row,i)=>{
    if(row.sequence!==4+i||row.filename!==files[i]||!row.filename.startsWith(String(row.sequence).padStart(3,'0')+'_')||row.mode!=='transaction'||row.postgresMajor!==17)throw new Error('Invalid migration sequence or mode');
    const bytes=await readFile(new URL(row.filename,directory));
    if(createHash('sha256').update(bytes).digest('hex')!==row.sha256)throw new Error('Migration checksum drift: '+row.filename);
    return {...row,sql:bytes.toString('utf8')};
  }));
}
export async function history(client){
  const {rows:[catalog]}=await client.query(`SELECT to_regclass('npay_meta.schema_migrations') AS registry,
    EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND c.relkind IN('r','p','v','m','S','f')) AS occupied`);
  if(!catalog.registry){if(catalog.occupied)throw new Error('Unexplained objects without Npay migration history');return [];}
  const rows=(await client.query('SELECT sequence,name,checksum FROM npay_meta.schema_migrations ORDER BY sequence')).rows;
  if(!rows.length)throw new Error('Existing metadata table with missing migration history');
  return rows;
}
export function pending(plan,rows){
  for(const [i,row] of rows.entries())if(row.sequence!==plan[i]?.sequence||row.name!==plan[i].filename||row.checksum!==plan[i].sha256)throw new Error('Inconsistent migration history or checksum drift');
  return plan.slice(rows.length);
}
async function verifyInventory(client,applied){
  const expected=new Set(applied.flatMap(m=>[...m.sql.matchAll(/CREATE TABLE (npay(?:_meta|_private)?\.\w+)/gi)].map(match=>match[1])));
  const {rows}=await client.query("SELECT n.nspname||'.'||c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p','f') AND n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND NOT (n.nspname='npay_app' AND pg_get_userbyid(n.nspowner)='npay_accounts' AND c.relowner=n.nspowner)");
  for(const {name} of rows)if(!expected.delete(name))throw new Error('Unexplained database table: '+name);
  if(expected.size)throw new Error('Missing migrated database table: '+[...expected][0]);
}
export async function migrate(pool,settings,apply=false){
  const plan=await readPlan(),client=await pool.connect();
  try{
    await checkIdentity(client,settings);
    await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(668729)');
    const applied=await history(client),rest=pending(plan,applied);
    await verifyInventory(client,plan.slice(0,applied.length));
    if(apply){await client.query('SET LOCAL ROLE npay_owner');
      for(const file of rest){const begin=performance.now();await client.query(file.sql);
        await client.query('INSERT INTO npay_meta.schema_migrations(sequence,name,checksum,runner_version,duration_ms) VALUES($1,$2,$3,$4,$5)',[file.sequence,file.filename,file.sha256,'1',Math.round(performance.now()-begin)]);}
    }
    await client.query('COMMIT');return rest.map(r=>r.filename);
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
export async function ready(client,settings){
  await checkIdentity(client,settings);
  if(pending(await readPlan(),await history(client)).length)throw new Error('Pending dedicated Npay migrations');
  const functions={
    'post_allocation(uuid,text)':['npay_api'],
    'reserve_transfer(uuid,text)':['npay_api'],
    'transition_transfer(uuid,integer,uuid)':['npay_worker','npay_reconciler'],
    'settle_transfer(uuid,uuid)':['npay_worker','npay_reconciler'],
    'release_reservation(uuid,uuid)':['npay_worker','npay_reconciler'],
    'post_verified_refund(uuid,text)':['npay_api'],
    'claim_work()':['npay_worker'],
    'process_observation()':['npay_worker'],
    'prepare_sandbox_instruction(uuid,uuid,text,npay.positive_minor,text,bigint,text,text,text,text,text,npay.positive_minor,timestamptz,text,uuid)':['npay_api'],
    'prepare_sandbox_instruction(uuid,uuid,text,npay.positive_minor,text,bigint,text,text,text,text,text,npay.positive_minor,timestamptz,text)':['npay_api'],
    'approve_sandbox_instruction(uuid,text,text,text)':['npay_api'],
    'submit_sandbox_transfer(uuid,text,text,text)':['npay_api'],
    'read_sandbox_transfer(uuid)':['npay_api'],
    'claim_sandbox_transfer(text,text[],text[])':['npay_worker'],
    'arm_sandbox_submission(uuid,text,bigint,text,timestamptz)':['npay_worker'],
    'manage_sandbox_transfer(uuid,text,text)':['npay_api'],
    'expire_sandbox_reservations(text)':['npay_worker'],
    'local_passkey_invite(bytea,bytea)':['npay_api'],
    'local_passkey_enroll(bytea,uuid,bytea,text,bytea,bigint)':['npay_api'],
    'local_passkey_lookup(bytea,text)':['npay_api'],
    'issue_local_operator_session(bytea,uuid,text,bigint,bigint,bytea,bytea)':['npay_api'],
    'local_operator_principal(bytea)':['npay_api'],
    'end_local_operator_session(bytea)':['npay_api'],
    'record_sandbox_result(uuid,text,text,text,text,text,text,bigint,text,bigint,text,bigint)':['npay_worker']
  };
  const signatures=Object.keys(functions);
  const {rows:[checks]}=await client.query(`SELECT
    (SELECT bool_and(COALESCE(has_function_privilege(current_user,to_regprocedure('npay_private.'||f.signature),'EXECUTE')=f.allowed,false))
     FROM unnest($1::text[],$2::boolean[]) f(signature,allowed)) AS scoped_functions,
    NOT EXISTS(SELECT FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace
      WHERE n.nspname IN ('npay','npay_private','npay_meta') AND t.relkind='r'
      AND (has_table_privilege(current_user,t.oid,'INSERT,UPDATE,DELETE,TRUNCATE') OR
      (n.nspname<>'npay_meta' AND t.relname NOT IN ('countries','currencies') AND NOT (t.relrowsecurity AND t.relforcerowsecurity)))) AS protected_tables,
    NOT EXISTS(SELECT FROM pg_proc p WHERE p.pronamespace='npay_private'::regnamespace AND p.prosecdef AND
      (p.proowner<>'npay_owner'::regrole OR NOT coalesce('search_path=pg_catalog, pg_temp'=ANY(p.proconfig),false))) AS trusted_functions`,
      [signatures,signatures.map(k=>functions[k].includes(settings.user))]);
  if(!checks.scoped_functions||!checks.protected_tables||!checks.trusted_functions) throw new Error('Dedicated financial command, RLS or grant mismatch');
}
